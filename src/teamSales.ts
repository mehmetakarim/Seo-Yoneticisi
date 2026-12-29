/**
 * Site satış verisi: IdeaSoft siparişleri, terk edilen siparişler ve terk edilen sepetler.
 *
 * Satırlar cihaza IdeaSoft'tan değil Supabase'den gelir: `team-ideasoft` işlevi her sayfayı
 * sunucuda alıp yazar, bu dosya yalnızca "bir sayfa daha al" der ve sonra tabloyu okur.
 */
import { ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { teamAccessIssue, teamClient, teamProject, teamReachable, teamSession, teamUser, teamWorkspace } from "./teamConnection";
import { fetchTeamCouponOrders, fetchTeamCoupons, syncTeamSalesPage, type SalesSource } from "./teamIdeasoft";
import { teamContacts } from "./teamContacts";
import { teamQuotes } from "./teamQuotes";
import { couponKey, type MatchQuote } from "./salesMatching";
import type { Quote } from "./types";
import { salesState, type SalesState } from "./salesState.ts";

export { salesState, type SalesState };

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
  billing_address: string;
  billing_zip: string;
  shipping_address: string;
  item_count: number | null;
  ordered_at: string | null;
  counted: boolean | null;
  /** Bu kaydın IdeaSoft'tan en son alındığı an. */
  synced_at: string | null;
  quote_id: string | null;
  /** Siparişin işlendiği kişi kartı (zamanlanmış eşitleme doldurur). */
  contact_id: string | null;
  match_method: "coupon" | "suggested" | "manual" | null;
  /** Sipariş anındaki kurlar: `{ USD: [alış, satış] }`. Eski önbellekte bulunmayabilir. */
  currency_rates?: unknown;
  team_order_items: SalesOrderItem[];
  /** Satılan ürünlerin sipariş alınırken saklanan alış fiyatı; göç uygulanmadıysa gelmez. */
  team_order_costs?: SalesOrderCost[];
}
export interface SalesOrderCost { sku: string; buying_price: number; buying_currency: string; list_price: number | null }
export interface SalesAbandoned {
  kind: "order" | "cart";
  session_id: string;
  customer_name: string;
  customer_email: string;
  /** Telefon göçü uygulanmadıysa boş gelir. */
  customer_phone: string;
  amount: number | null;
  items: { sku: string; name: string; qty: number | null }[];
  mail_sent: boolean | null;
  started_at: string | null;
  remote_updated_at: string | null;
  handled_at: string | null;
}

const orderColumns = "remote_id,transaction_id,status,payment_status,payment_type,currency,amount,tax_amount,coupon_discount,promotion_discount,shipping_amount,final_amount," +
  "customer_name,customer_email,customer_phone,member_group,billing_name,billing_tax_no,billing_tax_office,billing_city,billing_address,billing_zip,shipping_address,item_count,ordered_at," +
  "counted,synced_at,quote_id,contact_id,match_method,currency_rates,team_order_items(sku,name,qty,unit_price,currency)";
const abandonedColumns = "kind,session_id,customer_name,customer_email,amount,items,mail_sent,started_at,remote_updated_at,handled_at";
const missingTables = "Sipariş tabloları bu Supabase projesinde henüz kurulmadı. Önce göçü çalıştırın.";
export const ORDER_STATUS: Record<string, string> = {
  waiting_for_approval: "Onay bekliyor", approved: "Onaylandı", being_prepared: "Hazırlanıyor",
  on_accumulation: "Tedarik sürecinde", fulfilled: "Kargoya verildi", delivered: "Teslim edildi",
  personal_status_2: "Kargoya verildi (Drop)",
  waiting_for_payment: "Ödeme bekliyor", cancelled: "İptal", deleted: "Silindi", refunded: "İade edildi",
};

/** Durumun görünen adı. Mağazanın kendi tanımladığı durumlar `personal_status_N` olarak gelir. */
export function orderStatusLabel(status: string) {
  const custom = /^personal_status_(\d+)$/.exec(status);
  return ORDER_STATUS[status] ?? (custom ? `Mağaza özel durumu ${custom[1]}` : status || "Durum yok");
}

function context() {
  const client = teamClient.value, workspace = teamWorkspace.value;
  if (!client || !workspace || !teamSession.value || teamAccessIssue.value) throw new Error("Önce ekip çalışma alanını açın.");
  return { client, workspace };
}

/**
 * Çevrimdışı çalışma: Supabase'den okunan son liste cihazda saklanır. Bağlantı yoksa ya da istek
 * ağ hatasıyla düşerse saklanan liste döner; tablo yok / yetki yok gibi gerçek hatalar gizlenmez.
 */
const cacheScope = () => JSON.stringify([teamProject.value, teamUser.value, teamWorkspace.value, "sales"]);
/** Son okuma cihazdaki kopyadan geldiyse true; ekran "çevrimdışı" notunu buna göre gösterir. */
export const salesOffline = { value: false };
async function cachedRead<T>(key: string, read: () => Promise<{ data: unknown; error: { code?: string } | null; status: number }>): Promise<T[]> {
  const scope = cacheScope();
  const saved = () => invoke<T[] | null>("team_cache", { scope, request: { action: "read", key } }).then((rows) => rows ?? []);
  if (teamReachable.value === false || !navigator.onLine) { salesOffline.value = true; return saved(); }
  const result = await read().catch(() => null);
  if (!result || (result.error && (result.status === 0 || result.status >= 500))) { salesOffline.value = true; return saved(); }
  if (result.error) throw readError(result.error);
  salesOffline.value = false;
  if (scope === cacheScope()) {
    await invoke("team_cache", { scope, request: { action: "write", key, data: result.data } }).catch(() => undefined);
  }
  return result.data as T[];
}

/**
 * Cihazda saklı son sipariş ve terk edilen kayıt listeleri; ağa gitmez. Görevler ilk açılışta
 * bunlarla kurulur ki satış işleri taze veri gelene kadar listede eksik kalmasın.
 */
export async function savedSales(): Promise<{ orders: SalesOrder[]; abandoned: SalesAbandoned[] }> {
  const scope = cacheScope();
  const read = <T>(key: string) => invoke<T[] | null>("team_cache", { scope, request: { action: "read", key } })
    .then((rows) => rows ?? []).catch(() => [] as T[]);
  const [orders, abandoned] = await Promise.all([read<SalesOrder>("orders"), read<SalesAbandoned>("abandoned")]);
  return { orders, abandoned: abandoned.map((row) => ({ ...row, customer_phone: row.customer_phone ?? "" })) };
}

function readError(error: { code?: string; message?: string }) {
  return new Error(error.code === "PGRST205" || error.code === "42P01" ? missingTables : "Sipariş verisi Supabase’den okunamadı.");
}

export async function listSalesOrders(limit = 500): Promise<SalesOrder[]> {
  const { client, workspace } = context();
  const read = (columns: string) => client.from("team_orders").select(columns).eq("workspace_id", workspace)
    .order("ordered_at", { ascending: false, nullsFirst: false }).limit(limit).retry(false);
  return cachedRead<SalesOrder>("orders", async () => {
    const result = await read(`${orderColumns},team_order_costs(sku,buying_price,buying_currency,list_price)`);
    // Maliyet tablosu (20261229004800) henüz kurulmamış projede liste yine açılsın.
    return ["PGRST200", "PGRST205", "42P01"].includes(result.error?.code ?? "") ? await read(orderColumns) : result;
  });
}

export async function listSalesAbandoned(limit = 500): Promise<SalesAbandoned[]> {
  const { client, workspace } = context();
  const read = (columns: string) => client.from("team_abandoned").select(columns).eq("workspace_id", workspace)
    .order("remote_updated_at", { ascending: false, nullsFirst: false }).limit(limit).retry(false);
  const rows = await cachedRead<SalesAbandoned>("abandoned", async () => {
    const result = await read(`${abandonedColumns},customer_phone`);
    // Telefon sütunu henüz eklenmemiş projede liste yine açılsın.
    return result.error?.code === "42703" ? await read(abandonedColumns) : result;
  });
  return rows.map((row) => ({ ...row, customer_phone: row.customer_phone ?? "" }));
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

/** Bu cihazda süren bir eşitleme var mı; elle ve kendiliğinden eşitleme üst üste binmesin. */
let busy = false;

/**
 * Üç kaynağı sırayla, sayfa sayfa eşitler. IdeaSoft hız sınırı için sayfalar arasında beklenir.
 * `abandonedDays`: terk edilen kayıtlarda geriye bakılan gün; kendiliğinden eşitleme kısa tutar.
 */
export async function syncSales(progress: (text: string) => void, abandonedDays = 60): Promise<SalesSyncResult> {
  if (busy) throw new Error("Eşitleme zaten sürüyor; bitmesini bekleyin.");
  busy = true;
  try {
    return await runSync(progress, abandonedDays);
  } finally {
    busy = false;
  }
}

async function runSync(progress: (text: string) => void, abandonedDays: number): Promise<SalesSyncResult> {
  const { workspace } = context();
  const result: SalesSyncResult = { orders: 0, abandoned: 0, withoutItems: 0, cartsWithoutItems: 0, cartItemKeys: [], truncated: false };
  const sources: [SalesSource, string][] = [
    ["orders", await ordersSince()], ["abandoned_orders", daysAgo(abandonedDays)], ["abandoned_carts", daysAgo(abandonedDays)],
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

// ---------------------------------------------------------------------------
// Uygulama açıkken kendiliğinden eşitleme
// ---------------------------------------------------------------------------
// Sunucudaki zamanlanmış toplayıcı (GitHub) saat başı kurulu olsa da gerçekte günde birkaç kez
// çalışıyor. Açık duran uygulama, son eşitleme bir saatten eskiyse aynı işi kendisi başlatır.
// Kişi kartına işleme ve kupon eşleştirmesi yine sunucu toplayıcısında / "Şimdi al"da kalır.

/** `finishedAt` değişince açık ekranlar listeyi yeniden okur. */
export const salesAutoSync = ref({ running: false, finishedAt: 0 });
const AUTO_STALE = 60 * 60_000, AUTO_CHECK = 5 * 60_000, AUTO_ABANDONED_DAYS = 7;
let autoChecked = 0, autoAttempt = { scope: "", at: 0 };

/** İki tablodaki en yeni eşitleme anı; hiç eşitlenmediyse ya da okunamadıysa null. */
async function latestSync(): Promise<number | null> {
  const { client, workspace } = context();
  const read = (table: "team_orders" | "team_abandoned") => client.from(table).select("synced_at").eq("workspace_id", workspace)
    .order("synced_at", { ascending: false }).limit(1).retry(false);
  const results = await Promise.all([read("team_orders"), read("team_abandoned")]);
  if (results.some((result) => result.error)) return null;
  const times = results.flatMap((result) => {
    const at = Date.parse(String(result.data?.[0]?.synced_at ?? ""));
    return Number.isFinite(at) ? [at] : [];
  });
  return times.length ? Math.max(...times) : null;
}

/**
 * Son eşitleme bir saatten eskiyse eşitler; eşitleme yaptıysa true döner. Sık çağrılabilir:
 * sunucuya en çok beş dakikada bir sorar, bu cihazdan saatte en çok bir kez dener. Hiç
 * eşitlenmemiş çalışma alanında (ilk, bir yıllık alım) devreye girmez; o elle başlatılır.
 */
export async function autoSyncSales(): Promise<boolean> {
  if (busy || !navigator.onLine || teamReachable.value !== true || Date.now() - autoChecked < AUTO_CHECK) return false;
  autoChecked = Date.now();
  let started = false;
  try {
    context();
    const scope = cacheScope();
    if (autoAttempt.scope === scope && Date.now() - autoAttempt.at < AUTO_STALE) return false;
    const stale = async () => { const latest = await latestSync(); return latest !== null && Date.now() - latest > AUTO_STALE; };
    if (!await stale()) return false;
    // Aynı anda açık birkaç uygulama birlikte başlamasın: rastgele bekle, sonra yeniden bak.
    await new Promise((resolve) => setTimeout(resolve, Math.random() * 20_000));
    if (busy || scope !== cacheScope() || !await stale()) return false;
    autoAttempt = { scope, at: Date.now() };
    started = true;
    salesAutoSync.value = { ...salesAutoSync.value, running: true };
    await syncSales(() => undefined, AUTO_ABANDONED_DAYS);
    return true;
  } catch {
    // Yetki ya da ağ hatası: sessiz kal; saat dolunca yeniden denenir, "Şimdi al" hatayı gösterir.
    return false;
  } finally {
    if (started) salesAutoSync.value = { running: false, finishedAt: Date.now() };
  }
}

// ---------------------------------------------------------------------------
// Teklif eşleştirme ve satış sayma kararı
// ---------------------------------------------------------------------------

export type MatchMethod = "coupon" | "suggested" | "manual";
const writeError = (error: { code?: string }) => new Error(
  !navigator.onLine || teamReachable.value === false ? "Bu işlem için internet ve Supabase bağlantısı gerekiyor."
    : error.code === "42501" ? "Bu işlem için çalışma alanında düzenleme yetkisi gerekiyor."
    : error.code === "PGRST202" ? "Eşleştirme göçü bu Supabase projesinde henüz uygulanmadı."
    : error.code === "PT404" ? "Sipariş ya da teklif bulunamadı. Listeyi yenileyin."
    : "İşlem Supabase’e kaydedilemedi.");

/** `quote` null ise eşleşme kaldırılır. */
export async function matchSalesOrder(order: number, quote: string | null, method: MatchMethod | null) {
  const { client, workspace } = context();
  const result = await client.rpc("team_match_order", {
    target_workspace: workspace, target_order: order, target_quote: quote, method: quote ? method : null,
  });
  if (result.error) throw writeError(result.error);
}

/** true = satış say, false = sayma, null = kurala bırak. */
export async function countSalesOrder(order: number, decision: boolean | null) {
  const { client, workspace } = context();
  const result = await client.rpc("team_count_order", { target_workspace: workspace, target_order: order, decision });
  if (result.error) throw writeError(result.error);
}

/** Terk edilen kaydı kişi kartına bağlamak için gereken kadar kişi bilgisi. */
export interface SalesContact { id: string; name: string; company: string; email: string; phone: string }
export interface MatchQuotes { list: MatchQuote[]; byId: Map<string, Quote>; contacts: SalesContact[] }

const phoneKey = (text: string) => { const digits = text.replace(/\D/g, ""); return digits.length >= 10 ? digits.slice(-10) : ""; };
/** Kişileri kimlik, e-posta ve telefona göre bir kez dizinler; liste süzülürken her satırda yeniden taranmaz. */
export function indexSalesContacts(contacts: readonly SalesContact[]) {
  const byId = new Map<string, SalesContact>(), byEmail = new Map<string, SalesContact>(), byPhone = new Map<string, SalesContact>();
  for (const contact of contacts) {
    byId.set(contact.id, contact);
    const mail = contact.email.trim().toLocaleLowerCase("en"), number = phoneKey(contact.phone);
    if (mail && !byEmail.has(mail)) byEmail.set(mail, contact);
    if (number && !byPhone.has(number)) byPhone.set(number, contact);
  }
  /** Bağlı kişi kimliği varsa o; yoksa aynı e-posta ya da aynı telefonla kayıtlı kişi. */
  return (email: string, phone: string, id?: string | null) =>
    (id ? byId.get(id) : undefined) ?? byEmail.get(email.trim().toLocaleLowerCase("en")) ?? byPhone.get(phoneKey(phone) || "-") ?? null;
}

/** Eşleştirmede kullanılan teklifler; kişi bilgisi (firma, e-posta, telefon) teklife eklenir. */
export async function loadMatchQuotes(): Promise<MatchQuotes> {
  context();
  let quotes = await teamQuotes.list(true);
  if (!quotes.length) quotes = await teamQuotes.list();
  const people = await teamContacts.list("", true, "", "", true);
  const contacts = new Map(people.map((contact) => [String(contact.id), contact]));
  const byId = new Map<string, Quote>();
  const list: MatchQuote[] = [];
  for (const quote of quotes) {
    if (typeof quote.id !== "string") continue;
    byId.set(quote.id, quote);
    const contact = quote.contact_id === null ? undefined : contacts.get(String(quote.contact_id));
    list.push({
      id: quote.id, no: quote.no, status: quote.status, date: quote.sent_at ?? quote.created_at,
      contact_name: contact?.name ?? quote.contact_name ?? "", contact_company: contact?.company ?? "",
      contact_email: contact?.email ?? "", contact_phone: contact?.phone ?? "",
      skus: quote.items.flatMap((item) => item.sku ? [item.sku] : []),
    });
  }
  return {
    list, byId,
    contacts: people.flatMap(({ id, name, company, email, phone, archived }) =>
      typeof id === "string" && !archived ? [{ id, name, company, email, phone }] : []),
  };
}

/** Sipariş satış sayılıyorsa ve teklif hâlâ "gönderildi" ise teklifi kazanıldı yapar; olmazsa sessizce bırakır. */
export async function markQuoteWon(quote: Quote | undefined, order: Pick<SalesOrder, "status" | "payment_status" | "counted">) {
  if (!quote || quote.status !== "sent" || salesState(order) !== "sale") return false;
  try {
    await teamQuotes.transition(quote, "won", "");
    return true;
  } catch {
    return false;
  }
}

/**
 * Kuponla kesin eşleştirme. Ekip kuponu teklif numarasıyla oluşturur; sipariş yanıtında kupon
 * kodu olmadığı için önce kullanılmış kuponlar listelenir, teklif numarasına uyanlar için
 * "bu kuponla gelen siparişler" sorulur. Yalnızca kupon indirimi olan, eşleşmemiş siparişler bağlanır.
 */
export async function matchCouponOrders(orders: readonly SalesOrder[], quotes: MatchQuotes, progress: (text: string) => void) {
  const open = new Map(orders.filter((order) => !order.quote_id && order.coupon_discount).map((order) => [order.remote_id, order]));
  if (!open.size) return 0;
  const byCoupon = new Map<string, MatchQuote>();
  for (const quote of quotes.list) {
    const key = couponKey(quote.no);
    if (key.length >= 4 && quote.status !== "draft" && quote.status !== "lost") byCoupon.set(key, quote);
  }
  const hits: { code: string; quote: MatchQuote }[] = [];
  for (let page = 1; page <= 10; page++) {
    progress(`Kuponlar okunuyor — sayfa ${page}`);
    const batch = await fetchTeamCoupons(page);
    for (const coupon of batch.coupons) {
      const quote = byCoupon.get(couponKey(coupon.code));
      if (quote) hits.push({ code: coupon.code, quote });
    }
    if (!batch.has_more) break;
    await new Promise((resolve) => setTimeout(resolve, 1600));
  }
  let matched = 0;
  for (let start = 0; start < hits.length; start += 10) {
    const chunk = hits.slice(start, start + 10);
    progress(`Kuponlu siparişler eşleştiriliyor — ${Math.min(start + 10, hits.length)} / ${hits.length}`);
    const result = await fetchTeamCouponOrders(chunk.map((hit) => hit.code));
    for (const found of result.matches) {
      const quote = chunk.find((hit) => hit.code === found.code)?.quote;
      // Sayfa dolusu sipariş dönen kod süzgecin çalışmadığına işarettir; güvenli tarafta kalınır.
      if (!quote || found.full) continue;
      for (const id of found.orders) {
        const order = open.get(id);
        if (!order) continue;
        await matchSalesOrder(id, quote.id, "coupon");
        await markQuoteWon(quotes.byId.get(quote.id), order);
        open.delete(id);
        matched++;
      }
    }
  }
  return matched;
}

// ---------------------------------------------------------------------------
// Yönetim Ekranı: aylık kâr hedefi (USD)
// ---------------------------------------------------------------------------

/** `monthly` USD kâr hedefi. `ready: false` → hedef göçleri bu projede henüz uygulanmadı; ekran bunu söyler. */
export interface SalesTarget { ready: boolean; monthly: number | null }

export async function readSalesTarget(): Promise<SalesTarget> {
  const { client, workspace } = context();
  let ready = true;
  const rows = await cachedRead<{ monthly_profit_usd: number | null }>("profit-target", async () => {
    const result = await client.from("team_sales_targets").select("monthly_profit_usd").eq("workspace_id", workspace).retry(false);
    // Tablo yok (004600) ya da sütun henüz yeniden adlandırılmadı (004700).
    if (["PGRST205", "42P01", "42703"].includes(result.error?.code ?? "")) { ready = false; return { data: [], error: null, status: 200 }; }
    return result;
  });
  const monthly = rows[0]?.monthly_profit_usd;
  return { ready, monthly: typeof monthly === "number" && monthly > 0 ? monthly : null };
}

/** null hedefi kaldırır. */
export async function saveSalesTarget(monthly: number | null) {
  const { client, workspace } = context();
  const result = await client.rpc("team_set_sales_target", { target_workspace: workspace, monthly });
  if (result.error) {
    throw result.error.code === "PGRST202" ? new Error("Hedef göçü bu Supabase projesinde henüz uygulanmadı.") : writeError(result.error);
  }
}
