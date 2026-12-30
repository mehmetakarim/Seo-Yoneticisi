/**
 * SEO raporlarının "kâr gözü": bir ürünün analiz dönemindeki satışı ve kârı.
 *
 * SEO raporları yalnızca tıklamayı sayıyordu; aynı tıklama kaybı, ayda 800 $ kâr bırakan
 * üründe acil, hiç satmayan üründe ikincil. Bu modül siparişleri ve kataloğu yerel önbellekten
 * okur (ağa gitmez) ve ürün başına satış/kâr satırını verir. Hesap Kârlılık ekranıyla aynı
 * (`profitTable`), iki ekran farklı rakam göstermez.
 */
import { computed, ref, type Ref } from "vue";
import { teamWorkspace } from "./teamConnection";
import { salesAutoSync, savedSales, type SalesOrder } from "./teamSales";
import { readCachedTeamCatalog } from "./teamCatalog";
import { productFacts, profitTable, skuKey, type ProfitRow } from "./dashboard";

type Catalog = NonNullable<Awaited<ReturnType<typeof readCachedTeamCatalog>>>;
const orders = ref<SalesOrder[]>([]);
const products = ref<Catalog["products"]>([]);
let loadedFor = "";
let loadedAt = 0;

async function load() {
  const workspace = teamWorkspace.value ?? "";
  const stamp = salesAutoSync.value.finishedAt ?? 0;
  if (!workspace || (loadedFor === workspace && loadedAt === Number(stamp))) return;
  loadedFor = workspace;
  loadedAt = Number(stamp);
  const [sales, catalog] = await Promise.all([savedSales().catch(() => null), readCachedTeamCatalog().catch(() => null)]);
  if (workspace !== teamWorkspace.value) return;
  orders.value = sales?.orders ?? [];
  products.value = catalog?.products ?? [];
  // Önbellek henüz boşsa (ilk açılış) sonraki ekran açılışında yeniden denenir.
  if (!orders.value.length) loadedFor = "";
}

const usd = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function useProductMoney(days: Readonly<Ref<number>>) {
  void load();
  /** Dönemde satışı olan ürünler; anahtar küçük harfli SKU. */
  const sold = computed(() => {
    const map = new Map<string, ProfitRow>();
    if (!orders.value.length) return map;
    const table = profitTable(orders.value, productFacts(products.value), products.value, [], false, days.value);
    for (const row of table.rows) if (row.qty > 0) map.set(skuKey(row.sku), row);
    return map;
  });
  const of = (sku: string) => sold.value.get(skuKey(sku));
  /** Tablo hücresi: kâr biliniyorsa USD, satış var ama alış fiyatı yoksa "alış yok", satış yoksa "—". */
  const cell = (sku: string) => {
    const row = of(sku);
    return !row ? "—" : row.profit === null ? "alış yok" : usd.format(Math.round(row.profit));
  };
  /** Bir rapordaki ürünlerden kaçı satıyor ve dönemde ne kadar kâr bıraktı. */
  const lens = (skus: readonly string[]) => {
    let count = 0, profit = 0;
    for (const key of new Set(skus.map(skuKey))) {
      const row = sold.value.get(key);
      if (!row) continue;
      count++;
      profit += row.profit ?? 0;
    }
    return { count, profit, text: count ? `${count} ürün satıyor · ${usd.format(Math.round(profit))} kâr` : "Satan ürün yok" };
  };
  return { ready: computed(() => orders.value.length > 0), of, cell, lens };
}
