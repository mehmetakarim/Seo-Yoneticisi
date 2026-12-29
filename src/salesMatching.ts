/**
 * Sipariş ↔ teklif eşleştirmesinin saf mantığı (ağ yok, durum yok — testi `tests/salesMatching.test.ts`).
 *
 * İki yol var:
 *  1. **Kupon**: ekip kuponu teklif numarasıyla oluşturur; sipariş o kuponla geldiyse eşleşme kesindir.
 *  2. **Öneri**: kuponsuz siparişte kimlik (e-posta, telefon, firma adı) ve ortak ürün koduna bakılır.
 *     Teklifi satın almacı alıp siparişi muhasebe geçebildiği için tek başına e-posta yetmez;
 *     öneri her zaman ekip onayıyla eşleşir.
 */

export interface MatchOrder {
  remote_id: number;
  ordered_at: string | null;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  billing_name: string;
  skus: string[];
}
export interface MatchQuote {
  id: string;
  no: string;
  status: string;
  /** Gönderim tarihi, yoksa kayıt tarihi. */
  date: string | null;
  contact_name: string;
  contact_company: string;
  contact_email: string;
  contact_phone: string;
  skus: string[];
}
export interface MatchSuggestion {
  quote: MatchQuote;
  /** "strong": kimlik + ortak ürün. "possible": yalnızca kimlik. */
  strength: "strong" | "possible";
  reasons: string[];
  score: number;
}

/** Kupon kodu ile teklif numarası: büyük/küçük harf ve tire, boşluk gibi ayraçlar yok sayılır. */
export const couponKey = (text: string) => text.toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, "");

const SUFFIXES = new Set(["as", "aş", "ltd", "şti", "sti", "san", "tic", "ve", "limited", "şirketi", "sirketi", "anonim", "ticaret", "sanayi"]);
/** Firma adını karşılaştırma için sadeleştirir: küçük harf, noktalama ve şirket ekleri atılır. */
export function nameKey(text: string) {
  return text.toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}]+/gu, " ").split(" ")
    .filter((word) => word.length > 1 && !SUFFIXES.has(word)).join(" ");
}
const phoneKey = (text: string) => { const digits = text.replace(/\D/g, ""); return digits.length >= 10 ? digits.slice(-10) : ""; };
const skuKey = (text: string) => text.trim().toLocaleLowerCase("en");
const sameName = (a: string, b: string) => {
  const left = nameKey(a), right = nameKey(b);
  if (left.length < 5 || right.length < 5) return false;
  return left === right || (Math.min(left.length, right.length) >= 8 && (left.includes(right) || right.includes(left)));
};

const DAY = 86_400_000;
/** Teklif siparişten en çok bu kadar gün önce verilmiş olabilir. */
export const MATCH_WINDOW_DAYS = 90;
const OPEN = new Set(["sent", "won", "expired"]);

export function suggestMatches(order: MatchOrder, quotes: readonly MatchQuote[], limit = 5): MatchSuggestion[] {
  const orderedAt = order.ordered_at ? Date.parse(order.ordered_at) : NaN;
  const orderSkus = new Set(order.skus.map(skuKey).filter(Boolean));
  const email = order.customer_email.trim().toLocaleLowerCase("en");
  const phone = phoneKey(order.customer_phone);
  const found: (MatchSuggestion & { gap: number })[] = [];
  for (const quote of quotes) {
    if (!OPEN.has(quote.status)) continue;
    const quotedAt = quote.date ? Date.parse(quote.date) : NaN;
    // Teklif siparişten sonra verilmiş olamaz (bir günlük saat farkı payı bırakılır).
    const gap = Number.isFinite(orderedAt) && Number.isFinite(quotedAt) ? orderedAt - quotedAt : NaN;
    if (!Number.isFinite(gap) || gap < -DAY || gap > MATCH_WINDOW_DAYS * DAY) continue;
    const reasons: string[] = [];
    let identity = 0;
    if (email && email === quote.contact_email.trim().toLocaleLowerCase("en")) { identity += 3; reasons.push("aynı e-posta"); }
    if (phone && phone === phoneKey(quote.contact_phone)) { identity += 3; reasons.push("aynı telefon"); }
    const names = [quote.contact_company, quote.contact_name].filter(Boolean);
    if (names.some((name) => sameName(name, order.billing_name))) { identity += 2; reasons.push("fatura adı aynı firma"); }
    else if (names.some((name) => sameName(name, order.customer_name))) { identity += 2; reasons.push("aynı ad"); }
    if (!identity) continue;
    const quoteSkus = [...new Set(quote.skus.map(skuKey).filter(Boolean))];
    const shared = quoteSkus.filter((sku) => orderSkus.has(sku)).length;
    if (shared) reasons.push(shared === quoteSkus.length ? "tekliftekilerin tümü siparişte" : `${shared} ortak ürün`);
    found.push({
      quote, reasons, gap, strength: shared ? "strong" : "possible",
      score: identity + (shared ? 2 + (shared === quoteSkus.length ? 1 : 0) : 0),
    });
  }
  return found.sort((a, b) => b.score - a.score || a.gap - b.gap).slice(0, limit).map(({ gap: _gap, ...rest }) => rest);
}
