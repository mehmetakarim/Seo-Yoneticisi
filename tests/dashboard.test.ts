import { test } from "node:test";
import assert from "node:assert/strict";
import {
  catalogCostTl, missingCosts, orderFigure, productTasks, profitTable, resolveCost, productFacts, summarizeAbandoned, summarizePipeline, summarizeSales, targetPace,
  type PipelineQuote,
} from "../src/dashboard.ts";
import type { SalesAbandoned, SalesOrder } from "../src/teamSales.ts";

const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();
const order = (extra: Partial<SalesOrder> = {}): SalesOrder => ({
  remote_id: 1, transaction_id: "", status: "approved", payment_status: "success", payment_type: "", currency: "TL",
  amount: 1000, tax_amount: 200, coupon_discount: null, promotion_discount: null, shipping_amount: 0, final_amount: 1200,
  customer_name: "", customer_email: "", customer_phone: "", member_group: "", billing_name: "", billing_tax_no: "",
  billing_tax_office: "", billing_city: "", billing_address: "", billing_zip: "", shipping_address: "", item_count: 1,
  ordered_at: local(2026, 12, 29), counted: null, currency_rates: { USD: [29.9, 30], EUR: [32.9, 33], TL: [1, 1] }, synced_at: null, quote_id: null, contact_id: null, match_method: null,
  team_order_items: [{ sku: "A-1", name: "Yazıcı", qty: 1, unit_price: 1000, currency: "TL" }], ...extra,
});
const facts = productFacts([
  // 100 USD liste, 3.600 TL (KDV dahil) → net 3.000 TL; alış 70 USD → 2.100 TL.
  { sku: "a-1", facts: { currency_abbr: "USD", price1: 100, buying_price: 70, tax_rate: 20, price_tl: 3600, main_category: "Yazıcılar" } },
  { sku: "B-2", facts: { currency_abbr: "TL", price1: 500, buying_price: null, tax_rate: 20, price_tl: 600, category: "Sarf" } },
]);
const near = (actual: number | null, expected: number) => assert.ok(actual !== null && Math.abs(actual - expected) < 0.005, `${actual} ≠ ${expected}`);

test("alış fiyatı ürünün TL fiyat oranıyla, KDV hariç TL'ye çevrilir", () => {
  near(catalogCostTl({ price1: 100, buying_price: 70, tax_rate: 20, price_tl: 3600 }), 2100);
  near(catalogCostTl({ price1: 100, buying_price: 70, tax_rate: null, price_tl: 3600 }), 2100);
  assert.equal(catalogCostTl({ price1: 100, buying_price: null, tax_rate: 20, price_tl: 3600 }), null);
  assert.equal(catalogCostTl({ price1: 0, buying_price: 70, tax_rate: 20, price_tl: 3600 }), null);
  // Girilmemiş (0) ve bariz hatalı (TL fiyata USD alış) alış fiyatı bilinmiyor sayılır.
  assert.equal(catalogCostTl({ price1: 45000, buying_price: 0, tax_rate: 20, price_tl: 54000 }), null);
  assert.equal(catalogCostTl({ price1: 45000, buying_price: 679.25, tax_rate: 20, price_tl: 54000 }), null);
  // TL fiyatlı üründe çok düşük alış fiyatı USD'dir; dövizli üründe aynı durum veri hatasıdır.
  assert.deepEqual(resolveCost(679.25, "TL", 45000), { cost: 679.25, currency: "USD" });
  assert.equal(resolveCost(5, "USD", 422), null);
  assert.deepEqual(resolveCost(298.45, "usd", 422), { cost: 298.45, currency: "USD" });
  assert.equal(resolveCost(0, "USD", 422), null);
});

test("sipariş kârı: KDV ve kargo düşülür, indirim kalemlere paylaştırılır, maliyetsiz kalem kâra girmez", () => {
  const figure = orderFigure(order({
    amount: null, final_amount: 3960, tax_amount: 600, shipping_amount: 360, // net ürün geliri 3.000
    team_order_items: [
      { sku: "A-1", name: "Yazıcı", qty: 1, unit_price: 3000, currency: "TL" },
      { sku: "B-2", name: "Toner", qty: 2, unit_price: 500, currency: "TL" },
    ],
  }), facts)!;
  near(figure.net, 3000);
  near(figure.lines[0].net, 2250); // 3000 / 4000 pay
  near(figure.costedNet, 2250);
  near(figure.profit, 5); // 2.250 TL / 30 = 75 USD gelir − 70 USD alış
  near(figure.costedUsd, 75);
  assert.equal(figure.lines[1].profit, null);
  assert.equal(figure.lines[0].category, "Yazıcılar");
  assert.equal(orderFigure(order({ currency: "USD" }), facts), null);
});

test("net gelir sipariş tutarından indirim düşülerek alınır; dövizli kalem siparişin kuruyla paylaştırılır", () => {
  const mixed = order({
    amount: 13000, coupon_discount: 1000, tax_amount: 2400, final_amount: 15900, // vade farkı 1.500 gelire girmez
    currency_rates: { USD: [49.9, 50], TL: [1, 1] },
    team_order_items: [
      { sku: "A-1", name: "Yazıcı", qty: 1, unit_price: 160, currency: "USD" }, // 8.000 TL
      { sku: "B-2", name: "Toner", qty: 4, unit_price: 500, currency: "TL" }, // 2.000 TL
    ],
  });
  const figure = orderFigure(mixed, facts)!;
  near(figure.net, 12000);
  near(figure.lines[0].net, 9600);
  near(figure.profit, 122); // 9.600 TL / 50 = 192 USD − 70 USD
  // Kur yoksa karışık siparişte kâr hesaplanmaz, gelir yine sayılır.
  const blind = orderFigure({ ...mixed, currency_rates: null }, facts)!;
  near(blind.net, 12000);
  assert.equal(blind.costedNet, 0);
  // Tek para birimli siparişte kura gerek yok.
  const single = orderFigure(order({ amount: 1000, currency_rates: null, team_order_items: [{ sku: "A-1", name: "Y", qty: 1, unit_price: 20, currency: "USD" }] }), facts)!;
  // USD kuru olmayan siparişte kâr dolara çevrilemez.
  assert.equal(single.lines[0].profit, null);
  near(orderFigure(order({ amount: 1000, currency_rates: { USD: [50, 50] }, team_order_items: [{ sku: "A-1", name: "Y", qty: 1, unit_price: 20, currency: "USD" }] }), facts)!.lines[0].net, 1000);
  near(single.lines[0].net, 1000);
  // Alış fiyatı EUR olan ürün siparişin EUR ve USD kurlarıyla dolara çevrilir: 60 EUR × 33 / 30 = 66 USD.
  const euro = productFacts([{ sku: "E-1", facts: { currency_abbr: "EUR", price1: 100, buying_price: 60, tax_rate: 20, price_tl: 3960 } }]);
  near(orderFigure(order({ amount: 3000, team_order_items: [{ sku: "E-1", name: "E", qty: 1, unit_price: 100, currency: "EUR" }] }), euro)!.profit, 100 - 66);
});

test("siparişle saklanan alış fiyatı katalogdan önce gelir; katalogda olmayan ürün de kâra girer", () => {
  // Katalogda yok (stoğu bitti), TL fiyatlı, alış fiyatı USD girilmiş: 45.000 TL liste, 679,25 USD alış.
  const sold = order({
    amount: 39582.5, currency_rates: { USD: [51.4, 51.5], TL: [1, 1] },
    team_order_items: [{ sku: "ENT-1", name: "Yazıcı", qty: 1, unit_price: 45000, currency: "TL" }],
    team_order_costs: [{ sku: "ent-1", buying_price: 679.25, buying_currency: "", list_price: 45000 }],
  });
  const figure = orderFigure(sold, new Map())!;
  near(figure.profit, 39582.5 / 51.5 - 679.25);
  near(figure.costedNet, 39582.5);
  // Saklanan değer, katalogdaki bugünkü alış fiyatının (70 USD) yerine kullanılır.
  const kept = orderFigure(order({ amount: 3000, team_order_items: [{ sku: "A-1", name: "Y", qty: 1, unit_price: 100, currency: "USD" }],
    team_order_costs: [{ sku: "A-1", buying_price: 80, buying_currency: "USD", list_price: 100 }] }), facts)!;
  near(kept.profit, 100 - 80);
});

test("alış fiyatı eksik ürünler: satılmış ve kârı hesaplanamayanlar, gelire göre sıralı", () => {
  const now = new Date(2026, 11, 29, 12);
  const line = (sku: string, unit_price: number, qty = 1) => ({ sku, name: `Ürün ${sku}`, qty, unit_price, currency: "TL" });
  const rows = missingCosts([
    order({ remote_id: 1, amount: 5000, team_order_items: [line("A-1", 3000), line("YOK-1", 2000)] }),
    order({ remote_id: 2, amount: 9000, team_order_items: [line("YOK-2", 9000, 3)] }),
    order({ remote_id: 3, amount: 2000, team_order_items: [line("yok-1", 2000)] }),
    // Dövizli üründe tutarsız alış fiyatı: girilmiş ama güvenilmiyor.
    order({ remote_id: 4, amount: 3000, team_order_items: [{ sku: "SUS-1", name: "Şüpheli", qty: 1, unit_price: 100, currency: "USD" }],
      team_order_costs: [{ sku: "SUS-1", buying_price: 5, buying_currency: "USD", list_price: 100 }] }),
    order({ remote_id: 5, amount: 9999, status: "cancelled", team_order_items: [line("IPTAL", 9999)] }),
    order({ remote_id: 6, amount: 9999, ordered_at: local(2026, 9, 1), team_order_items: [line("ESKI", 9999)] }),
  ], facts, now);
  assert.deepEqual(rows.map((row) => [row.reference, row.qty, Math.round(row.revenue), row.problem]), [
    ["YOK-2", 3, 9000, "missing"], ["YOK-1", 2, 4000, "missing"], ["SUS-1", 1, 3000, "suspect"],
  ]);
});

test("satıştan çıkan ürün işleri: satanın sayfası eksikse ve trafik alıp satmayan", () => {
  const now = new Date(2026, 11, 29, 12);
  const line = (sku: string, unit_price: number, qty = 1) => ({ sku, name: sku, qty, unit_price, currency: "TL" });
  const tasks = productTasks([
    order({ remote_id: 1, amount: 9000, team_order_items: [line("SAT-1", 3000, 3)] }),
    order({ remote_id: 2, amount: 1000, team_order_items: [line("tam-1", 1000)] }),
    order({ remote_id: 3, amount: 5000, ordered_at: local(2026, 10, 1), team_order_items: [line("ESKI-1", 5000)] }),
    order({ remote_id: 4, amount: 5000, status: "cancelled", team_order_items: [line("IPTAL-1", 5000)] }),
  ], [
    { sku: "sat-1", name: "Satan, açıklaması yok", meta_done: true, details_done: false },
    { sku: "TAM-1", name: "Satan, tamam", meta_done: true, details_done: true },
    { sku: "ESKI-1", name: "Eskiden satmış", meta_done: false, details_done: false },
  ], [
    { sku: "ESKI-1", name: "Eskiden satmış", clicks: 48, impressions: 1455 },
    { sku: "SAT-1", name: "Satan", clicks: 90, impressions: 900 },
    { sku: "AZ-1", name: "Az tıklanan", clicks: 4, impressions: 300 },
    { sku: "IPTAL-1", name: "Yalnızca iptal", clicks: 12, impressions: 100 },
  ], now);
  assert.deepEqual(tasks.map((task) => [task.kind, task.reference, task.qty, Math.round(task.revenue), task.clicks, task.missing]), [
    ["sold_page", "sat-1", 3, 9000, 0, "ürün açıklaması"],
    ["no_sales", "ESKI-1", 0, 0, 48, ""],
    ["no_sales", "IPTAL-1", 0, 0, 12, ""],
  ]);
});

test("ürün kârlılık tablosu: trafik, satış ve kâr tek satırda; dört grup", () => {
  const now = new Date(2026, 11, 29, 12);
  const usd = { USD: [29.9, 30], TL: [1, 1] };
  const sale = (id: number, sku: string, amount: number, cost: number | null, qty = 1) => order({
    remote_id: id, amount, currency_rates: usd, team_order_items: [{ sku, name: `Ad ${sku}`, qty, unit_price: amount / qty, currency: "TL" }],
    team_order_costs: cost === null ? [] : [{ sku, buying_price: cost, buying_currency: "USD", list_price: amount / qty / 30 }],
  });
  const table = profitTable([
    sale(1, "KAZANAN", 30000, 800),      // 1.000 USD gelir, 200 kâr
    sale(2, "GIZLI", 3000, 60),          // 100 USD gelir, 40 kâr, az trafik
    sale(3, "ZARAR", 3000, 99),          // marj %1
    sale(4, "BILINMEZ", 3000, null),
    order({ remote_id: 5, amount: 9000, ordered_at: local(2026, 6, 1), team_order_items: [{ sku: "SATMAYAN", name: "Eski satış", qty: 1, unit_price: 9000, currency: "TL" }] }),
  ], new Map(), [{ sku: "SATMAYAN", name: "Satmayan ürün" }, { sku: "SESSIZ", name: "Sessiz ürün" }], [
    { sku: "kazanan", clicks: 120, impressions: 3000 }, { sku: "SATMAYAN", clicks: 90, impressions: 2000 },
    { sku: "GIZLI", clicks: 3, impressions: 40 }, { sku: "ZARAR", clicks: 200, impressions: 5000 },
    { sku: "SESSIZ", clicks: 1, impressions: 10 }, { sku: "X1", clicks: 2, impressions: 10 },
    { sku: "X2", clicks: 1, impressions: 10 }, { sku: "X3", clicks: 1, impressions: 10 }, { sku: "X4", clicks: 1, impressions: 10 },
  ], true, 90, now);
  const group = (sku: string) => table.rows.find((row) => row.sku.toUpperCase() === sku)!.group;
  assert.equal(table.highClicks, 90);
  assert.deepEqual(["KAZANAN", "SATMAYAN", "GIZLI", "ZARAR", "BILINMEZ", "SESSIZ"].map(group),
    ["winner", "no_sales", "hidden", "low_profit", "unknown", "other"]);
  const winner = table.rows[0];
  assert.equal(winner.sku, "KAZANAN");
  near(winner.profit, 200);
  near(winner.margin, 0.2);
  assert.equal(winner.clicks, 120);
  assert.equal(table.rows.find((row) => row.sku === "BILINMEZ")!.clicks, null);
  assert.equal(table.rows.find((row) => row.sku === "SATMAYAN")!.name, "Satmayan ürün");
});

test("dönem özeti: bugün, bu ay, geçen ayın aynı günü; bekleyen ve sayılmayan ayrılır", () => {
  const now = new Date(2026, 11, 29, 18);
  const summary = summarizeSales([
    order({ remote_id: 1 }),
    order({ remote_id: 2, ordered_at: local(2026, 12, 28) }),
    order({ remote_id: 3, ordered_at: local(2026, 12, 3), status: "cancelled" }),
    order({ remote_id: 4, ordered_at: local(2026, 12, 10), status: "waiting_for_approval" }),
    order({ remote_id: 5, ordered_at: local(2026, 12, 11), status: "cancelled", counted: true }),
    order({ remote_id: 6, ordered_at: local(2026, 11, 20) }),
    order({ remote_id: 7, ordered_at: local(2026, 11, 30) }),
    order({ remote_id: 8, ordered_at: local(2026, 12, 5), currency: "USD" }),
  ], facts, now);
  assert.equal(summary.today.orders, 1);
  assert.equal(summary.yesterday.orders, 1);
  assert.equal(summary.month.orders, 3);
  near(summary.month.revenue, 3600);
  assert.deepEqual(summary.pending, { count: 1, amount: 1200 });
  assert.equal(summary.previousToDate.orders, 1);
  assert.equal(summary.previousMonth.orders, 2);
  assert.equal(summary.otherCurrency, 1);
  near(summary.daily[28].revenue, 1200);
  assert.equal(summary.daily.length, 31);
  // Net 1.000 TL / 30 = 33,33 USD; alış 70 USD → zarar; kapsama tam.
  near(summary.today.profit, 1000 / 30 - 70);
  assert.ok(summary.forecastProfit !== null && summary.forecastProfit < 0);
  near(summary.today.coverage, 1);
  assert.equal(summary.topProducts[0].key, "a-1");
  assert.equal(summary.topProducts[0].qty, 4);
  assert.equal(summary.topCategories[0].name, "Yazıcılar");
  assert.ok(summary.forecast !== null && summary.forecast > summary.month.revenue);
});

test("teklif hattı: bekleyen, süresi dolmak üzere, siparişe dönen ve ortalama gün", () => {
  const now = new Date(2026, 11, 29, 12);
  const quote = (id: string, extra: Partial<PipelineQuote> = {}): PipelineQuote => ({
    id, status: "sent", currency: "USD", grand_total: 100, sent_at: local(2026, 12, 20), created_at: local(2026, 12, 19), valid_until: null, ...extra,
  });
  const summary = summarizePipeline([
    quote("q1", { valid_until: local(2027, 1, 2) }),
    quote("q2", { currency: "TRY", grand_total: 5000, valid_until: local(2027, 3, 1) }),
    quote("q3", { status: "won", sent_at: local(2026, 12, 24) }),
    quote("q4", { status: "draft" }),
    quote("q5", { status: "lost", sent_at: local(2026, 6, 1) }),
    quote("q6", { sent_at: local(2024, 3, 1), grand_total: 999999 }),
  ], [
    order({ remote_id: 1, quote_id: "q3", ordered_at: local(2026, 12, 28) }),
    order({ remote_id: 2, quote_id: "q3", ordered_at: local(2026, 12, 29) }),
    order({ remote_id: 3, quote_id: "q1", status: "cancelled" }),
  ], now);
  assert.equal(summary.waiting, 2);
  assert.deepEqual(summary.waitingTotals, [["USD", 100], ["TRY", 5000]]);
  assert.equal(summary.expiringSoon, 1);
  assert.equal(summary.sent90, 3);
  assert.equal(summary.converted90, 1);
  near(summary.averageDays, 4);
});

test("terk edilenler: yalnızca son 14 günün ilgilenilmemiş kayıtları", () => {
  const row = (extra: Partial<SalesAbandoned>): SalesAbandoned => ({
    kind: "cart", session_id: "s", customer_name: "", customer_email: "", customer_phone: "", amount: 100, items: [],
    mail_sent: null, started_at: null, remote_updated_at: local(2026, 12, 27), handled_at: null, ...extra,
  });
  assert.deepEqual(summarizeAbandoned([
    row({ customer_phone: "0532" }), row({}), row({ handled_at: local(2026, 12, 28) }), row({ remote_updated_at: local(2026, 12, 1) }),
  ], new Date(2026, 11, 29)), { open: 2, amount: 200, reachable: 1 });
});

test("hedef gidişatı", () => {
  const pace = targetPace(50_000, 200_000, new Date(2026, 11, 16, 12));
  near(pace.done, 0.25);
  near(pace.expected, 0.5);
  assert.equal(pace.remaining, 150_000);
  assert.equal(pace.daysLeft, 15);
});
