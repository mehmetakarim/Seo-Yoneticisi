/**
 * Site satış verisi: IdeaSoft siparişleri, terk edilen siparişler ve terk edilen sepetler.
 *
 * Satırlar cihaza IdeaSoft'tan değil Supabase'den gelir: `team-ideasoft` işlevi her sayfayı
 * sunucuda alıp yazar, bu dosya yalnızca "bir sayfa daha al" der ve sonra tabloyu okur.
 */
import { teamAccessIssue, teamClient, teamSession, teamWorkspace } from "./teamConnection";
import { syncTeamSalesPage, type SalesSource } from "./teamIdeasoft";

export interface SalesOrderItem { sku: string; name: string; qty: number | null; unit_price: number | null; currency: string }
export interface SalesOrder {
  remote_id: number;
  transaction_id: string;
  status: string;
  payment_status: string;
  payment_type: string;
  currency: string;
  amount: number | null;
  tax_amount: number | null;
  coupon_discount: number | null;
  promotion_discount: number | null;
  shipping_amount: number | null;
  final_amount: number | null;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  member_group: string;
  billing_name: string;
  billing_tax_no: string;
  billing_tax_office: string;
  billing_city: string;
  item_count: number | null;
  ordered_at: string | null;
  counted: boolean | null;
  quote_id: string | null;
  team_order_items: SalesOrderItem[];
}
export interface SalesAbandoned {
  kind: "order" | "cart";
  session_id: string;
  customer_name: string;
  customer_email: string;
  amount: number | null;
  items: { sku: string; name: string; qty: number | null }[];
  mail_sent: boolean | null;
  started_at: string | null;
  remote_updated_at: string | null;
  handled_at: string | null;
}
export type SalesState = "sale" | "pending" | "excluded";

const orderColumns = "remote_id,transaction_id,status,payment_status,payment_type,currency,amount,tax_amount,coupon_discount,promotion_discount,shipping_amount,final_amount," +
  "customer_name,customer_email,customer_phone,member_group,billing_name,billing_tax_no,billing_tax_office,billing_city,item_count,ordered_at," +
  "counted,quote_id,team_order_items(sku,name,qty,unit_price,currency)";
const abandonedColumns = "kind,session_id,customer_name,customer_email,amount,items,mail_sent,started_at,remote_updated_at,handled_at";
const missingTables = "Sipariş tabloları bu Supabase projesinde henüz kurulmadı. Önce göçü çalıştırın.";
const confirmed = new Set(["approved", "being_prepared", "on_accumulation", "fulfilled", "delivered"]);
const closed = new Set(["cancelled", "deleted", "refunded", "refund_requested", "returned"]);

export const ORDER_STATUS: Record<string, string> = {
  waiting_for_approval: "Onay bekliyor", approved: "Onaylandı", being_prepared: "Hazırlanıyor",
  on_accumulation: "Tedarik sürecinde", fulfilled: "Kargoya verildi", delivered: "Teslim edildi",
  waiting_for_payment: "Ödeme bekliyor", cancelled: "İptal", deleted: "Silindi", refunded: "İade edildi",
};

/**
 * Satış sayma kuralı. Ekip kararı (`counted`) her zaman kuraldan önce gelir. Kural yalnızca
 * ödemesi başarılı ve onaylanmış siparişi satış sayar; iptal/iade sayılmaz, kalanı ekip onayı bekler.
 */
export function salesState(order: Pick<SalesOrder, "status" | "payment_status" | "counted">): SalesState {
  if (order.counted !== null) return order.counted ? "sale" : "excluded";
  if (closed.has(order.status)) return "excluded";
  return order.payment_status === "success" && confirmed.has(order.status) ? "sale" : "pending";
}

function context() {
  const client = teamClient.value, workspace = teamWorkspace.value;
  if (!client || !workspace || !teamSession.value || teamAccessIssue.value) throw new Error("Önce ekip çalışma alanını açın.");
  return { client, workspace };
}

function readError(error: { code?: string; message?: string }) {
  return new Error(error.code === "PGRST205" || error.code === "42P01" ? missingTables : "Sipariş verisi Supabase’den okunamadı.");
}

export async function listSalesOrders(limit = 500): Promise<SalesOrder[]> {
  const { client, workspace } = context();
  const result = await client.from("team_orders").select(orderColumns).eq("workspace_id", workspace)
    .order("ordered_at", { ascending: false, nullsFirst: false }).limit(limit).retry(false);
  if (result.error) throw readError(result.error);
  return result.data as unknown as SalesOrder[];
}

export async function listSalesAbandoned(limit = 500): Promise<SalesAbandoned[]> {
  const { client, workspace } = context();
  const result = await client.from("team_abandoned").select(abandonedColumns).eq("workspace_id", workspace)
    .order("remote_updated_at", { ascending: false, nullsFirst: false }).limit(limit).retry(false);
  if (result.error) throw readError(result.error);
  return result.data as unknown as SalesAbandoned[];
}

const day = (date: Date) => date.toISOString().slice(0, 10);
const daysAgo = (count: number) => day(new Date(Date.now() - count * 86_400_000));

/** Siparişlerde son eşitlenen güncellemeden bir gün öncesi; ilk eşitlemede son bir yıl. */
async function ordersSince(): Promise<string> {
  const { client, workspace } = context();
  const result = await client.from("team_orders").select("remote_updated_at").eq("workspace_id", workspace)
    .not("remote_updated_at", "is", null).order("remote_updated_at", { ascending: false }).limit(1).retry(false);
  if (result.error) throw readError(result.error);
  const latest = result.data[0]?.remote_updated_at;
  return typeof latest === "string" ? day(new Date(new Date(latest).getTime() - 86_400_000)) : daysAgo(365);
}

export interface SalesSyncResult { orders: number; abandoned: number; withoutItems: number; cartsWithoutItems: number; cartItemKeys: string[]; truncated: boolean }
const SOURCE_LABEL: Record<SalesSource, string> = {
  orders: "Siparişler", abandoned_orders: "Terk edilen siparişler", abandoned_carts: "Terk edilen sepetler",
};
const MAX_PAGES = 200;

/** Üç kaynağı sırayla, sayfa sayfa eşitler. IdeaSoft hız sınırı için sayfalar arasında beklenir. */
export async function syncSales(progress: (text: string) => void): Promise<SalesSyncResult> {
  const { workspace } = context();
  const result: SalesSyncResult = { orders: 0, abandoned: 0, withoutItems: 0, cartsWithoutItems: 0, cartItemKeys: [], truncated: false };
  const sources: [SalesSource, string][] = [
    ["orders", await ordersSince()], ["abandoned_orders", daysAgo(60)], ["abandoned_carts", daysAgo(60)],
  ];
  for (const [source, since] of sources) {
    for (let page = 1; ; page++) {
      progress(`${SOURCE_LABEL[source]} alınıyor — sayfa ${page}`);
      const batch = await syncTeamSalesPage(source, page, since);
      if (teamWorkspace.value !== workspace) throw new Error("Çalışma alanı veya oturum değişti.");
      if (source === "orders") {
        result.orders += batch.written;
        result.withoutItems += batch.without_items ?? 0;
      } else {
        result.abandoned += batch.written;
        result.cartsWithoutItems += batch.without_items ?? 0;
        if (!result.cartItemKeys.length && batch.cart_item_keys?.length) result.cartItemKeys = batch.cart_item_keys;
      }
      if (!batch.has_more) break;
      if (page >= MAX_PAGES) { result.truncated = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 1600));
    }
  }
  return result;
}
