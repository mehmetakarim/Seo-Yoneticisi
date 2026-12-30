/**
 * Yönetim Ekranı hesapları — yalnızca saf işlevler; ekran ve testler aynı kodu kullanır.
 *
 * Satışın kaynağı site siparişidir (`salesState === "sale"`). Ciro siparişin müşteriye
 * yansıyan toplamıdır (TL). Kâr USD'dir ve TAHMİNİDİR: fiyatlar ve maliyetler USD tutulduğu
 * için ekibin hedefi de USD kârdır. Kalemin KDV'siz TL payı siparişin kendi USD satış kuruyla
 * dolara çevrilir, ürünün katalogdaki BUGÜNKÜ alış fiyatı (kendi biriminden yine siparişin
 * kuruyla dolara çevrilerek) düşülür; satış anındaki maliyet saklanmıyor.
 * Alış fiyatı bilinmeyen kalemler kâra girmez, kapsama oranı ayrıca gösterilir.
 */
import { salesState } from "./salesState.ts";
import type { SalesAbandoned, SalesOrder } from "./teamSales.ts";

export interface CatalogPrice {
  currency_abbr?: string | null; price1: number | null; buying_price: number | null;
  tax_rate: number | null; price_tl: number | null; category?: string | null; main_category?: string | null;
}
export interface ProductFacts {
  /** Alış fiyatı ürünün kendi para biriminde; bilinmiyorsa null. */
  cost: number | null; currency: string;
  /** Siparişte o para biriminin kuru yoksa kullanılan, mağazanın bugünkü fiyat oranıyla TL karşılığı. */
  costTl: number | null; category: string;
}

const positive = (value: number | null | undefined): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

/**
 * Alış fiyatının TL karşılığı (KDV hariç). Teklifteki maliyet çevrimiyle aynı yol: alış fiyatı
 * ürünün kendi biriminde, TL'ye geçiş mağazanın o ürün için yayımladığı TL fiyat / liste fiyatı oranıyla.
 */
export function catalogCostTl(product: CatalogPrice): number | null {
  const cost = product.buying_price;
  // Katalogda alış fiyatı girilmemiş ürünler 0 olarak geliyor; 0 "maliyetsiz" değil "bilinmiyor"dur.
  if (!positive(cost) || !positive(product.price1) || !positive(product.price_tl)) return null;
  if (cost < product.price1 * SUSPECT_COST_RATIO) return null;
  const rate = typeof product.tax_rate === "number" && Number.isFinite(product.tax_rate) && product.tax_rate >= 0 ? product.tax_rate : 20;
  return cost * (product.price_tl / (1 + rate / 100)) / product.price1;
}

/** Alış fiyatı / liste fiyatı bu oranın altındaysa alış fiyatına güvenilmez. */
export const SUSPECT_COST_RATIO = 0.15;

/**
 * Alış fiyatını yorumlar. Mağazada fiyat ve maliyetler USD tutulur; site TL sattığı için bazı
 * ürünlerin satış fiyatı TL girilmiştir ama alış fiyatı yine USD'dir (kullanıcı bilgisi, 29 Ara 2026).
 * Bu yüzden TL fiyatlı üründe liste fiyatının %15'inden düşük alış fiyatı USD kabul edilir.
 * Aynı oran dövizli üründe görülürse veri hatasıdır ve alış fiyatı bilinmiyor sayılır.
 * 0 ya da boş alış fiyatı "maliyetsiz" değil "girilmemiş"tir.
 */
export function resolveCost(price: number | null | undefined, currency: string, reference: number | null | undefined): { cost: number; currency: string } | null {
  if (!positive(price)) return null;
  const code = isTl(currency) ? "TL" : currency.trim().toUpperCase();
  if (positive(reference) && price < reference * SUSPECT_COST_RATIO) return code === "TL" ? { cost: price, currency: "USD" } : null;
  return { cost: price, currency: code };
}

export const skuKey = (sku: string) => sku.trim().toLocaleLowerCase("en");
export function productFacts(products: readonly { sku: string; facts: CatalogPrice }[]): Map<string, ProductFacts> {
  const facts = new Map<string, ProductFacts>();
  for (const product of products) {
    const resolved = resolveCost(product.facts.buying_price, product.facts.currency_abbr || "USD", product.facts.price1);
    // Birimi düzeltilen (TL ürüne USD girilmiş) alış fiyatında mağazanın TL oranı kullanılamaz.
    const sameCurrency = resolved?.currency === (product.facts.currency_abbr || "USD").trim().toUpperCase();
    facts.set(skuKey(product.sku), {
      cost: resolved?.cost ?? null, currency: resolved?.currency ?? "USD", costTl: sameCurrency ? catalogCostTl(product.facts) : null,
      category: (product.facts.main_category || product.facts.category || "").trim(),
    });
  }
  return facts;
}

/** `net` TL (KDV'siz gelir payı); `profit` USD, maliyeti bilinmiyorsa null. */
export interface LineFigure { sku: string; name: string; qty: number; net: number; profit: number | null; category: string }
/** `revenue`, `net`, `costedNet` TL; `costedUsd` ve `profit` USD. */
export interface OrderFigure { revenue: number; net: number; netUsd: number; costedNet: number; costedUsd: number; profit: number; lines: LineFigure[] }

/** Siparişle gelen kur tablosu `{ USD: [alış, satış] }` biçimindedir; satış kuru kullanılır. */
function orderRate(rates: unknown, currency: string): number | null {
  const code = currency.trim().toUpperCase();
  if (isTl(code)) return 1;
  const pair = rates && typeof rates === "object" ? (rates as Record<string, unknown>)[code] : null;
  const rate = Array.isArray(pair) ? pair[1] ?? pair[0] : pair;
  return positive(rate as number) ? rate as number : null;
}

const isTl = (currency: string) => ["", "TL", "TRY"].includes(currency.trim().toUpperCase());

/** Siparişin cirosu, KDV'siz ürün geliri ve kalem bazında tahmini kârı. TL olmayan sipariş null. */
export function orderFigure(order: SalesOrder, facts: ReadonlyMap<string, ProductFacts>): OrderFigure | null {
  if (!isTl(order.currency) || order.final_amount === null) return null;
  const revenue = order.final_amount;
  // `amount` ürünlerin KDV'siz TL toplamıdır; kupon ve kampanya indirimi ondan düşer. Müşterinin
  // ödediği toplamdaki vade farkı ve kargo ürün geliri değildir. `amount` yoksa toplamdan türetilir.
  const net = Math.max(0, order.amount !== null
    ? order.amount - (order.coupon_discount ?? 0) - (order.promotion_discount ?? 0)
    : revenue - (order.tax_amount ?? 0) - (order.shipping_amount ?? 0));
  // Kalem fiyatı ürünün kendi para birimindedir; paylaştırma için siparişin kendi kuruyla TL'ye çevrilir.
  const currencies = new Set(order.team_order_items.map((item) => item.currency.trim().toUpperCase()));
  const rates = order.team_order_items.map((item) => currencies.size < 2 ? 1 : orderRate(order.currency_rates, item.currency));
  const convertible = rates.every((rate) => rate !== null);
  const gross = order.team_order_items.map((item, index) => Math.max(0, (item.unit_price ?? 0) * (item.qty ?? 0) * (rates[index] ?? 0)));
  const total = gross.reduce((sum, value) => sum + value, 0);
  const lines: LineFigure[] = [];
  const usd = orderRate(order.currency_rates, "USD");
  let costedNet = 0, costedUsd = 0, profit = 0;
  order.team_order_items.forEach((item, index) => {
    const qty = item.qty ?? 0;
    const lineNet = total > 0 ? net * gross[index] / total : 0;
    const known = facts.get(skuKey(item.sku));
    // Önce siparişle birlikte saklanan alış fiyatı (satış anındaki ürün kartı), yoksa bugünkü katalog.
    const stored = order.team_order_costs?.find((cost) => skuKey(cost.sku) === skuKey(item.sku));
    const cost = stored
      ? resolveCost(stored.buying_price, stored.buying_currency || item.currency, stored.list_price ?? item.unit_price)
      : known && known.cost !== null ? { cost: known.cost, currency: known.currency } : null;
    // Kur bulunamayan karışık para birimli siparişte pay güvenilmez; USD kuru yoksa dolara çevrilemez.
    let lineProfit: number | null = null;
    if (convertible && usd !== null && cost && qty > 0) {
      const rate = orderRate(order.currency_rates, cost.currency);
      const unitUsd = rate !== null ? cost.cost * rate / usd : !stored && known?.costTl != null ? known.costTl / usd : null;
      if (unitUsd !== null) {
        lineProfit = lineNet / usd - unitUsd * qty;
        costedNet += lineNet; costedUsd += lineNet / usd; profit += lineProfit;
      }
    }
    lines.push({ sku: item.sku, name: item.name, qty, net: lineNet, profit: lineProfit, category: known?.category ?? "" });
  });
  return { revenue, net, netUsd: usd !== null ? net / usd : 0, costedNet, costedUsd, profit, lines };
}

export interface PeriodTotals {
  orders: number; revenue: number; net: number;
  /** KDV'siz ürün gelirinin USD karşılığı (siparişlerin kendi kuruyla). */
  netUsd: number;
  /** Tahmini kâr, USD. */
  profit: number;
  /** Net gelirin ne kadarının maliyeti biliniyor (0–1); kâr yalnızca bu kısım için hesaplanır. */
  coverage: number | null;
  /** Kârın, maliyeti bilinen net gelire oranı (ikisi de USD). */
  margin: number | null;
}
export interface RankedRow { key: string; name: string; qty: number; net: number; profit: number | null }
export interface DailyPoint { day: number; revenue: number; profit: number }
export interface SalesSummary {
  today: PeriodTotals; yesterday: PeriodTotals; month: PeriodTotals;
  /** Geçen ayın aynı gününe kadarki kısmı — bu ayla adil karşılaştırma. */
  previousToDate: PeriodTotals; previousMonth: PeriodTotals;
  last30: PeriodTotals;
  daily: DailyPoint[];
  /** Ay bu hızla biterse beklenen ciro (TL) ve kâr (USD). */
  forecast: number | null; forecastProfit: number | null;
  pending: { count: number; amount: number };
  topProducts: RankedRow[]; topCategories: RankedRow[];
  otherCurrency: number;
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
function totals(figures: readonly OrderFigure[]): PeriodTotals {
  const sum = (pick: (figure: OrderFigure) => number) => figures.reduce((value, figure) => value + pick(figure), 0);
  const net = sum((f) => f.net), costed = sum((f) => f.costedNet), costedUsd = sum((f) => f.costedUsd), profit = sum((f) => f.profit);
  return {
    orders: figures.length, revenue: sum((f) => f.revenue), net, netUsd: sum((f) => f.netUsd), profit,
    coverage: net > 0 ? costed / net : null, margin: costedUsd > 0 ? profit / costedUsd : null,
  };
}
function ranked(lines: readonly LineFigure[], key: (line: LineFigure) => string, name: (line: LineFigure) => string, limit: number): RankedRow[] {
  const rows = new Map<string, RankedRow & { costed: boolean }>();
  for (const line of lines) {
    const id = key(line);
    if (!id) continue;
    const row = rows.get(id) ?? { key: id, name: name(line), qty: 0, net: 0, profit: 0, costed: false };
    row.qty += line.qty;
    row.net += line.net;
    if (line.profit !== null) { row.profit = (row.profit ?? 0) + line.profit; row.costed = true; }
    rows.set(id, row);
  }
  return [...rows.values()].sort((a, b) => b.net - a.net).slice(0, limit)
    .map(({ costed, ...row }) => ({ ...row, profit: costed ? row.profit : null }));
}

/** `now` cihazın yerel saatidir; gün ve ay sınırları yerel takvime göre çizilir. */
export function summarizeSales(orders: readonly SalesOrder[], facts: ReadonlyMap<string, ProductFacts>, now = new Date()): SalesSummary {
  const today = startOfDay(now), tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const month = new Date(today.getFullYear(), today.getMonth(), 1);
  const previous = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const previousDays = new Date(today.getFullYear(), today.getMonth(), 0).getDate();
  const previousCut = new Date(previous.getFullYear(), previous.getMonth(), Math.min(today.getDate(), previousDays) + 1);
  const from30 = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29);
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();

  const sales: { at: Date; figure: OrderFigure }[] = [];
  const pending = { count: 0, amount: 0 };
  let otherCurrency = 0;
  for (const order of orders) {
    const at = order.ordered_at ? new Date(order.ordered_at) : null;
    if (!at || !Number.isFinite(at.getTime())) continue;
    const state = salesState(order);
    if (state === "excluded") continue;
    const figure = orderFigure(order, facts);
    if (!figure) { if (at >= previous) otherCurrency++; continue; }
    if (state === "pending") {
      if (at >= month && at < tomorrow) { pending.count++; pending.amount += figure.revenue; }
      continue;
    }
    sales.push({ at, figure });
  }
  const between = (from: Date, to: Date) => sales.filter((sale) => sale.at >= from && sale.at < to).map((sale) => sale.figure);
  const monthFigures = sales.filter((sale) => sale.at >= month && sale.at < tomorrow);
  const daily: DailyPoint[] = Array.from({ length: daysInMonth }, (_, index) => ({ day: index + 1, revenue: 0, profit: 0 }));
  for (const sale of monthFigures) {
    const point = daily[sale.at.getDate() - 1];
    point.revenue += sale.figure.revenue;
    point.profit += sale.figure.profit;
  }
  const monthTotals = totals(monthFigures.map((sale) => sale.figure));
  const recent = between(from30, tomorrow);
  const elapsedDays = Math.max(1 / 24, (now.getTime() - month.getTime()) / 86_400_000);
  const lines = recent.flatMap((figure) => figure.lines);
  return {
    today: totals(between(today, tomorrow)), yesterday: totals(between(yesterday, today)),
    month: monthTotals, previousToDate: totals(between(previous, previousCut)), previousMonth: totals(between(previous, month)),
    last30: totals(recent), daily,
    // Gün içindeki kısmi satış tahmini şişirmesin diye geçen sürenin kesri kullanılır.
    forecast: monthTotals.revenue > 0 ? monthTotals.revenue / elapsedDays * daysInMonth : null,
    forecastProfit: monthTotals.coverage ? monthTotals.profit / elapsedDays * daysInMonth : null,
    pending,
    topProducts: ranked(lines, (line) => skuKey(line.sku) || line.name, (line) => line.name || line.sku, 8),
    topCategories: ranked(lines.filter((line) => line.category), (line) => line.category, (line) => line.category, 6),
    otherCurrency,
  };
}

// ---------------------------------------------------------------------------
// Alış fiyatı eksik ürünler (Görevler'e iş olarak düşer)
// ---------------------------------------------------------------------------

/** Rust `SharedTodayCost` ile birebir. `revenue` KDV'siz TL. */
export interface MissingCost { reference: string; name: string; revenue: number; qty: number; problem: "missing" | "suspect" }
export const MISSING_COST_DAYS = 60;
export const MISSING_COST_LIMIT = 30;

/**
 * Son 60 günde satılmış, kârı hesaplanamayan ürünler; en çok gelir getiren önce. Sorun ya alış
 * fiyatının hiç bilinmemesi ya da girilen değerin liste fiyatına göre tutarsız olmasıdır
 * (dövizli üründe liste fiyatının %15'inin altı). Alış fiyatı girilince ürün listeden düşer.
 */
export function missingCosts(orders: readonly SalesOrder[], facts: ReadonlyMap<string, ProductFacts>, now = new Date()): MissingCost[] {
  const from = now.getTime() - MISSING_COST_DAYS * 86_400_000;
  const rows = new Map<string, MissingCost>();
  for (const order of orders) {
    const at = order.ordered_at ? new Date(order.ordered_at).getTime() : NaN;
    if (!Number.isFinite(at) || at < from || salesState(order) !== "sale") continue;
    const figure = orderFigure(order, facts);
    // USD kuru olmayan siparişte kâr zaten hesaplanamaz; bu alış fiyatı eksiği değildir.
    if (!figure || orderRate(order.currency_rates, "USD") === null) continue;
    figure.lines.forEach((line, index) => {
      const sku = line.sku.trim();
      if (line.profit !== null || !sku || line.qty <= 0) return;
      const stored = order.team_order_costs?.find((cost) => skuKey(cost.sku) === skuKey(sku));
      const item = order.team_order_items[index];
      const row = rows.get(skuKey(sku)) ?? { reference: sku, name: line.name || sku, revenue: 0, qty: 0, problem: "missing" as const };
      row.revenue += line.net;
      row.qty += line.qty;
      if (stored && positive(stored.buying_price) && !resolveCost(stored.buying_price, stored.buying_currency || item.currency, stored.list_price ?? item.unit_price)) row.problem = "suspect";
      rows.set(skuKey(sku), row);
    });
  }
  return [...rows.values()].sort((a, b) => b.revenue - a.revenue).slice(0, MISSING_COST_LIMIT);
}

// ---------------------------------------------------------------------------
// Satış verisinden ürün işleri (Görevler)
// ---------------------------------------------------------------------------

/** Rust `SharedTodayProductTask` ile birebir. */
export interface ProductTask {
  reference: string; name: string; kind: "sold_page" | "no_sales"; revenue: number; qty: number;
  clicks: number; impressions: number; missing: string; days: number;
}
export const PRODUCT_TASK_DAYS = 30;
/** Bu kadar tıklamanın altındaki ürün "trafik alıyor" sayılmaz. */
export const NO_SALES_MIN_CLICKS = 10;
const PRODUCT_TASK_LIMIT = 20;

/**
 * İki iş türü üretir:
 *  - `sold_page`: son 30 günde satış getiren ama sayfası tamamlanmamış katalog ürünü (başlık ve
 *    meta açıklaması ya da ürün açıklaması eksik) — en çok gelir getiren önce.
 *  - `no_sales`: Search Console raporunda tıklama alan ama son 30 günde hiç satmayan ürün — en çok
 *    tıklanan önce. ⚠️ Rapor yalnızca tıklama oranı fırsatı olan ürünleri satır satır tutuyor;
 *    tıklama oranı zaten iyi olan ürünler bu listeye girmez.
 */
export function productTasks(
  orders: readonly SalesOrder[],
  products: readonly { sku: string; name: string; meta_done: boolean; details_done: boolean }[],
  opportunities: readonly { sku: string; name: string; clicks: number; impressions: number }[],
  now = new Date(),
): ProductTask[] {
  const from = now.getTime() - PRODUCT_TASK_DAYS * 86_400_000;
  const sold = new Map<string, { qty: number; revenue: number }>();
  const none = new Map<string, ProductFacts>();
  for (const order of orders) {
    const at = order.ordered_at ? new Date(order.ordered_at).getTime() : NaN;
    if (!Number.isFinite(at) || at < from || salesState(order) !== "sale") continue;
    for (const line of orderFigure(order, none)?.lines ?? []) {
      const key = skuKey(line.sku);
      if (!key || line.qty <= 0) continue;
      const row = sold.get(key) ?? { qty: 0, revenue: 0 };
      row.qty += line.qty;
      row.revenue += line.net;
      sold.set(key, row);
    }
  }
  const pages: ProductTask[] = [];
  for (const product of products) {
    const sale = sold.get(skuKey(product.sku));
    if (!sale || (product.meta_done && product.details_done)) continue;
    const missing = [product.meta_done ? "" : "başlık ve meta açıklaması", product.details_done ? "" : "ürün açıklaması"].filter(Boolean).join(", ");
    pages.push({ reference: product.sku, name: product.name, kind: "sold_page", revenue: sale.revenue, qty: sale.qty, clicks: 0, impressions: 0, missing, days: PRODUCT_TASK_DAYS });
  }
  const idle: ProductTask[] = [];
  for (const row of opportunities) {
    if (row.clicks < NO_SALES_MIN_CLICKS || sold.has(skuKey(row.sku))) continue;
    idle.push({ reference: row.sku, name: row.name, kind: "no_sales", revenue: 0, qty: 0, clicks: row.clicks, impressions: row.impressions, missing: "", days: PRODUCT_TASK_DAYS });
  }
  return [
    ...pages.sort((a, b) => b.revenue - a.revenue).slice(0, PRODUCT_TASK_LIMIT),
    ...idle.sort((a, b) => b.clicks - a.clicks).slice(0, PRODUCT_TASK_LIMIT),
  ];
}

// ---------------------------------------------------------------------------
// Ürün kârlılık tablosu: "hangi ürüne emek harcarsam kâr artar?"
// ---------------------------------------------------------------------------

/**
 * winner: çok tıklanıyor, satıyor, kârlı · no_sales: çok tıklanıyor, satmıyor ·
 * hidden: az görünüyor ama gelen alıyor · low_profit: satıyor ama kâr bırakmıyor ·
 * unknown: satıyor ama alış fiyatı bilinmiyor · other: az trafik, satış yok.
 */
export type ProfitGroup = "winner" | "no_sales" | "hidden" | "low_profit" | "unknown" | "other";
export interface ProfitRow {
  sku: string; name: string; category: string;
  /** Rapor bu ürünü görmediyse null (GSC'de satırı yok ya da rapor eski). */
  clicks: number | null; impressions: number | null;
  qty: number;
  /** KDV'siz gelir, TL. */
  revenue: number;
  /** Tahmini kâr, USD; alış fiyatı bilinmiyorsa null. */
  profit: number | null;
  margin: number | null;
  group: ProfitGroup;
}
export interface ProfitTable {
  rows: ProfitRow[];
  days: number;
  /** "Çok tıklanıyor" eşiği (tıklama). */
  highClicks: number;
  /** Raporda bütün ürünlerin trafiği var mı; yoksa trafik grupları eksik kalır. */
  trafficComplete: boolean;
}
/** Bu marjın altı "kâr bırakmıyor" sayılır. */
export const LOW_MARGIN = 0.05;

export function profitTable(
  orders: readonly SalesOrder[], facts: ReadonlyMap<string, ProductFacts>,
  products: readonly { sku: string; name: string }[],
  traffic: readonly { sku: string; clicks: number; impressions: number }[], trafficComplete: boolean,
  days: number, now = new Date(),
): ProfitTable {
  type Acc = { sku: string; name: string; qty: number; revenue: number; costedUsd: number; profit: number; costed: boolean };
  const from = now.getTime() - days * 86_400_000;
  const sales = new Map<string, Acc>();
  for (const order of orders) {
    const at = order.ordered_at ? new Date(order.ordered_at).getTime() : NaN;
    if (!Number.isFinite(at) || at < from || salesState(order) !== "sale") continue;
    const usd = orderRate(order.currency_rates, "USD");
    for (const line of orderFigure(order, facts)?.lines ?? []) {
      const key = skuKey(line.sku);
      if (!key || line.qty <= 0) continue;
      const row = sales.get(key) ?? { sku: line.sku.trim(), name: line.name, qty: 0, revenue: 0, costedUsd: 0, profit: 0, costed: false };
      row.qty += line.qty;
      row.revenue += line.net;
      if (line.profit !== null && usd !== null) { row.profit += line.profit; row.costedUsd += line.net / usd; row.costed = true; }
      sales.set(key, row);
    }
  }
  const seen = new Map(traffic.map((row) => [skuKey(row.sku), row]));
  // "Çok tıklanıyor": tıklama alan ürünlerin üst üçte biri, en az 10 tıklama.
  const clicked = traffic.map((row) => row.clicks).filter((clicks) => clicks > 0).sort((a, b) => a - b);
  const highClicks = Math.max(10, clicked.length ? clicked[Math.floor(clicked.length * 2 / 3)] : 0);
  const names = new Map(products.map((product) => [skuKey(product.sku), product]));
  const keys = new Set([...names.keys(), ...seen.keys(), ...sales.keys()]);
  const rows: ProfitRow[] = [];
  for (const key of keys) {
    const sale = sales.get(key), visit = seen.get(key), listed = names.get(key);
    const margin = sale?.costed && sale.costedUsd > 0 ? sale.profit / sale.costedUsd : null;
    const high = !!visit && visit.clicks >= highClicks;
    const group: ProfitGroup = !sale ? (high ? "no_sales" : "other")
      : !sale.costed ? "unknown"
      : margin !== null && margin < LOW_MARGIN ? "low_profit"
      : high ? "winner" : "hidden";
    rows.push({
      sku: listed?.sku ?? sale?.sku ?? visit!.sku, name: listed?.name ?? sale?.name ?? visit!.sku,
      category: facts.get(key)?.category ?? "",
      clicks: visit ? visit.clicks : null, impressions: visit ? visit.impressions : null,
      qty: sale?.qty ?? 0, revenue: sale?.revenue ?? 0, profit: sale?.costed ? sale.profit : null, margin, group,
    });
  }
  rows.sort((a, b) => (b.profit ?? -Infinity) - (a.profit ?? -Infinity) || b.revenue - a.revenue || (b.clicks ?? 0) - (a.clicks ?? 0));
  return { rows, days, highClicks, trafficComplete };
}

// ---------------------------------------------------------------------------
// Teklif hattı ve terk edilenler
// ---------------------------------------------------------------------------

export interface PipelineQuote { id: string; status: string; currency: string; grand_total: number; sent_at: string | null; created_at: string; valid_until: string | null }
export interface PipelineSummary {
  /** Son 90 günde gönderilmiş, yanıt bekleyen teklifler. */
  waiting: number; waitingTotals: [string, number][]; expiringSoon: number;
  /** Son 90 günde gönderilen (ya da kapanan) teklifler ve bunlardan siparişe dönenler. */
  sent90: number; converted90: number;
  /** Tekliften siparişe geçen ortalama gün; eşleşmiş sipariş yoksa null. */
  averageDays: number | null;
}

export function summarizePipeline(quotes: readonly PipelineQuote[], orders: readonly SalesOrder[], now = new Date()): PipelineSummary {
  const waitingTotals = new Map<string, number>();
  const soon = now.getTime() + 7 * 86_400_000, from90 = now.getTime() - 90 * 86_400_000;
  const firstOrder = new Map<string, number>();
  for (const order of orders) {
    if (!order.quote_id || !order.ordered_at || salesState(order) === "excluded") continue;
    const at = new Date(order.ordered_at).getTime();
    if (Number.isFinite(at) && at < (firstOrder.get(order.quote_id) ?? Infinity)) firstOrder.set(order.quote_id, at);
  }
  let waiting = 0, expiringSoon = 0, sent90 = 0, converted90 = 0, days = 0, timed = 0;
  for (const quote of quotes) {
    if (quote.status === "draft") continue;
    const sent = new Date(quote.sent_at ?? quote.created_at).getTime();
    // Eski sistemden aktarılan yıllanmış "gönderildi" kayıtları hattı şişirmesin: yalnızca son 90 gün.
    if (quote.status === "sent" && Number.isFinite(sent) && sent >= from90) {
      waiting++;
      waitingTotals.set(quote.currency, (waitingTotals.get(quote.currency) ?? 0) + quote.grand_total);
      const until = quote.valid_until ? new Date(quote.valid_until).getTime() : NaN;
      if (Number.isFinite(until) && until <= soon) expiringSoon++;
    }
    const ordered = firstOrder.get(quote.id);
    if (Number.isFinite(sent) && sent >= from90) {
      sent90++;
      if (ordered !== undefined) converted90++;
    }
    if (ordered !== undefined && Number.isFinite(sent)) { days += Math.max(0, (ordered - sent) / 86_400_000); timed++; }
  }
  return { waiting, waitingTotals: [...waitingTotals.entries()], expiringSoon, sent90, converted90, averageDays: timed ? days / timed : null };
}

export interface AbandonedSummary { open: number; amount: number; reachable: number }
/** Son 14 günde terk edilmiş, henüz ilgilenilmemiş kayıtlar. */
export function summarizeAbandoned(rows: readonly SalesAbandoned[], now = new Date()): AbandonedSummary {
  const from = now.getTime() - 14 * 86_400_000;
  const summary = { open: 0, amount: 0, reachable: 0 };
  for (const row of rows) {
    const at = new Date(row.remote_updated_at ?? row.started_at ?? "").getTime();
    if (row.handled_at || !Number.isFinite(at) || at < from) continue;
    summary.open++;
    summary.amount += row.amount ?? 0;
    if (row.customer_phone || row.customer_email) summary.reachable++;
  }
  return summary;
}

/** Hedefe göre gidişat: gerçekleşen oran ve ayın geçen kısmına göre beklenen oran. */
export function targetPace(done: number, target: number, now = new Date()) {
  const month = new Date(now.getFullYear(), now.getMonth(), 1);
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const elapsed = Math.min(1, (now.getTime() - month.getTime()) / (days * 86_400_000));
  return { done: target > 0 ? done / target : 0, expected: elapsed, remaining: Math.max(0, target - done), daysLeft: days - now.getDate() };
}
