import { test } from "node:test";
import assert from "node:assert/strict";
import { couponKey, nameKey, suggestMatches, type MatchOrder, type MatchQuote } from "../src/salesMatching.ts";

const order = (extra: Partial<MatchOrder> = {}): MatchOrder => ({
  remote_id: 1, ordered_at: "2026-12-20T10:00:00Z", customer_name: "Selin Aydın", customer_email: "muhasebe@ornek.com",
  customer_phone: "+90 (532) 111 22 33", billing_name: "Örnek Bilişim Teknolojileri A.Ş.", skus: ["SKU-1", "SKU-2"], ...extra,
});
const quote = (id: string, extra: Partial<MatchQuote> = {}): MatchQuote => ({
  id, no: `T-${id}`, status: "sent", date: "2026-12-15T09:00:00Z", contact_name: "Mert Kılıç",
  contact_company: "ÖRNEK BİLİŞİM TEKNOLOJİLERİ", contact_email: "satinalma@ornek.com", contact_phone: "", skus: ["sku-1"], ...extra,
});

test("coupon and company keys ignore case, separators and company suffixes", () => {
  assert.equal(couponKey("t-2026-c505284064df"), couponKey("T2026C505284064DF"));
  assert.equal(nameKey("Örnek Bilişim Teknolojileri A.Ş."), nameKey("ÖRNEK BİLİŞİM TEKNOLOJİLERİ"));
  assert.equal(nameKey("Emka Haberleşme ve Savunma San.Tic.Ltd.Şti."), "emka haberleşme savunma");
});

test("a buyer's quote matches the accountant's order through the company name and a shared product", () => {
  const [match, ...rest] = suggestMatches(order(), [quote("a")]);
  assert.equal(rest.length, 0);
  assert.equal(match.strength, "strong");
  assert.deepEqual(match.reasons, ["fatura adı aynı firma", "tekliftekilerin tümü siparişte"]);
});

test("identity without a shared product is only a possible match; a shared product alone is nothing", () => {
  assert.equal(suggestMatches(order(), [quote("a", { skus: ["OTHER"] })])[0].strength, "possible");
  assert.deepEqual(suggestMatches(order(), [quote("a", { contact_company: "Başka Firma Ltd.", contact_name: "Başka Kişi" })]), []);
});

test("email and phone count, and the strongest and closest quote comes first", () => {
  const result = suggestMatches(order(), [
    quote("name"),
    quote("mail", { contact_email: "MUHASEBE@ornek.com", contact_company: "", date: "2026-12-01T09:00:00Z" }),
    quote("both", { contact_email: "muhasebe@ornek.com", contact_phone: "0532 111 22 33" }),
  ]);
  assert.deepEqual(result.map((item) => item.quote.id), ["both", "mail", "name"]);
  assert.deepEqual(result[0].reasons, ["aynı e-posta", "aynı telefon", "fatura adı aynı firma", "tekliftekilerin tümü siparişte"]);
});

test("drafts, lost quotes, quotes after the order and quotes older than the window are skipped", () => {
  assert.deepEqual(suggestMatches(order(), [
    quote("draft", { status: "draft" }), quote("lost", { status: "lost" }),
    quote("later", { date: "2026-12-25T00:00:00Z" }), quote("old", { date: "2026-08-01T00:00:00Z" }),
    quote("undated", { date: null }),
  ]), []);
  assert.equal(suggestMatches(order(), [quote("won", { status: "won" }), quote("expired", { status: "expired" })]).length, 2);
  assert.deepEqual(suggestMatches(order({ ordered_at: null }), [quote("a")]), []);
});
