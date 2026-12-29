/**
 * Satış sayma kuralı — saf modül (ekran, Yönetim hesapları ve testler ortak kullanır).
 * Sunucudaki karşılığı `team_private.order_is_sale`; ikisi birlikte değişmeli.
 */
export type SalesState = "sale" | "pending" | "excluded";

// `personal_status_2`: mağazanın kendi tanımladığı "Kargoya Verildi (Drop)" durumu — ürün distribütör
// deposundan doğrudan kargolanmış, yani gerçekleşmiş satış (kullanıcı bilgisi, 29 Ara 2026).
// IdeaSoft özel durumların adını vermiyor; yeni bir özel durum tanımlanırsa buraya eklenmeli.
const confirmed = new Set(["approved", "being_prepared", "on_accumulation", "fulfilled", "delivered", "personal_status_2"]);
const closed = new Set(["cancelled", "deleted", "refunded", "refund_requested", "returned"]);

/**
 * Ekip kararı (`counted`) her zaman kuraldan önce gelir. Kural yalnızca ödemesi başarılı ve
 * onaylanmış siparişi satış sayar; iptal/iade sayılmaz, kalanı ekip onayı bekler.
 */
export function salesState(order: { status: string; payment_status: string; counted: boolean | null }): SalesState {
  if (order.counted !== null) return order.counted ? "sale" : "excluded";
  if (closed.has(order.status)) return "excluded";
  return order.payment_status === "success" && confirmed.has(order.status) ? "sale" : "pending";
}
