<script setup lang="ts">
/**
 * Yükselmeye yakın sorgular — pozisyon 4–20, gösterim eşiğin üstünde.
 *
 * Bu ekran "sorun var" ile "şunu yaz" arasındaki farkı kapatıyor: sayfa düzeyinde
 * "bu sayfa az tıklanıyor" demek yerine, HANGİ ARAMADA kaçıncı sırada olduğunuzu söylüyor.
 * Satırdaki sorgu o ürün için doğrudan **hedef kelime adayı** — döngü burada kapanıyor:
 * GSC fırsatı buluyor, operatör seçiyor, mevcut üretim yazıyor.
 *
 * Ölçüm (2026-07-29): 120 sorgu / 69 ürün.
 */
import { computed } from "vue";
import { useStore } from "../../store";
import ToolShell from "./ToolShell.vue";
import { useReportSearch } from "../../useReportSearch";
import { useProductMoney } from "../../productMoney";
import SeoTable, { type TableCol, type TableRow } from "./SeoTable.vue";

const store = useStore();
const veri = computed(() => store.opportunity?.striking ?? []);
const { search, filtered } = useReportSearch(veri, (row) => [row.query, row.name, row.sku]);

/** Kâr sütunu: ürünün analiz dönemindeki tahmini kârı (USD). Tıklama aynı, para farklı olabilir. */
const money = useProductMoney(computed(() => store.opportunity?.days ?? 90));

const cols: TableCol[] = [
  { key: "name", label: "Sorgu / Ürün", type: "text" },
  { key: "imp", label: "Gösterim", type: "num" },
  { key: "clk", label: "Tıklama", type: "num" },
  { key: "pos", label: "Konum", type: "num" },
  { key: "miss", label: "Tahmini ek tıklama", type: "num", emphasis: "up", w: "minmax(112px, 1fr)" },
  { key: "kar", label: "Kâr", type: "num" },
  { key: "act", label: "İşlem", type: "actions", w: "70px" },
];

const n = (x: number) => Math.round(x).toString();
const rows = computed<TableRow[]>(() =>
  filtered.value.map((q) => ({
    id: q.sku + q.query,
    name: q.query,
    sub: q.name,
    values: { imp: n(q.impressions), clk: n(q.clicks), pos: q.position.toFixed(1), miss: n(q.missed_clicks), kar: money.cell(q.sku) },
    actions: [{ key: "open" }],
  })),
);

/** Satırın kimliği sku+sorgu; eylem için sku'ya geri dönmek gerekiyor. */
function skuOf(id: string): string | undefined {
  return veri.value.find((q) => q.sku + q.query === id)?.sku;
}
function ac(id: string) {
  const sku = skuOf(id);
  if (sku) store.openProduct(sku);
}
</script>

<template>
  <ToolShell
    v-model:query="search"
    search-placeholder="Sorgu, ürün veya SKU ara"
    :empty="!veri.length"
    empty-text="4–20. sırada, iyileştirilmeye değer bir arama bulunamadı."
  >
    <SeoTable
      :cols="cols"
      :rows="rows"
      :state="filtered.length ? 'normal' : 'empty'"
      :summary="`${filtered.length} aday sorgu · 4–20. sıra`"
      :count-label="`${filtered.length} satır`"
      empty-label="Aramaya uyan sorgu yok"
      @row="ac"
      @action="ac($event.id)"
    />
  </ToolShell>
</template>
