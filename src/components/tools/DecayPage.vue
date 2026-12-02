<script setup lang="ts">
/**
 * Düşüşte olanlar — önceki döneme göre trafik veya sıra kaybeden sayfalar.
 *
 * Neden ayrı bir araç: düşüşteki bir sayfa, hiç yükselmemiş olandan daha aciltir. Orada bir
 * şey BOZULMUŞ; müdahale edilmezse kayıp büyür. Ölçüm (2026-07-29): 49 sayfa, 907 tıklama
 * kaybı — ilk 10'un 6'sı 3D yazıcı, yani kayıp rastgele değil kategori kümeleniyor.
 */
import { computed, ref, watch } from "vue";
import { useStore } from "../../store";
import ToolShell from "./ToolShell.vue";
import SeoTable, { type TableCol, type TableRow } from "./SeoTable.vue";
import { useRowFocus } from "../../useRowFocus";
import { useReportSearch } from "../../useReportSearch";

const store = useStore();
const veri = computed(() => store.opportunity?.decay ?? []);
const { search, filtered } = useReportSearch(veri, (row) => [row.name, row.sku]);
const lost = computed(() => Math.round(filtered.value.reduce((sum, row) => sum + row.clicks_lost, 0)));

/** Uzun listede önce en çok kaybedeni göster. */
const limit = ref(30);
const focusId = useRowFocus("decay", () => veri.value.map((d) => d.sku), limit);
watch(focusId, (id) => { if (id) search.value = ""; });

const cols: TableCol[] = [
  { key: "name", label: "Ürün", type: "text" },
  { key: "clk", label: "Tıklama · önce → şimdi", type: "change" },
  { key: "pos", label: "Konum · önce → şimdi", type: "change" },
  { key: "loss", label: "Tıklama kaybı", type: "num", emphasis: "down" },
  { key: "act", label: "İşlem", type: "actions", w: "70px" },
];

const n = (x: number) => Math.round(x).toString();
const rows = computed<TableRow[]>(() =>
  filtered.value.slice(0, limit.value).map((d) => ({
    id: d.sku,
    selected: d.sku === focusId.value,
    name: d.name,
    sub: d.sku,
    // Konum düşüşü sayı olarak ARTIŞ demek (3.4 → 9.8 kötüleşme) — ikisi de "down".
    changes: {
      clk: { from: n(d.clicks_before), to: n(d.clicks_now), tone: d.clicks_now < d.clicks_before ? "down" : d.clicks_now > d.clicks_before ? "up" : undefined },
      pos: { from: d.position_before.toFixed(1), to: d.position_now.toFixed(1), tone: d.position_now > d.position_before ? "down" : d.position_now < d.position_before ? "up" : undefined },
    },
    values: { loss: `−${n(d.clicks_lost)}` },
    actions: [{ key: "open" }],
  })),
);
</script>

<template>
  <ToolShell
    v-model:query="search"
    search-placeholder="Ürün adı veya SKU ara"
    :empty="!veri.length"
    empty-text="Bu raporda gerileyen ürün sayfası bulunmadı."
  >
    <SeoTable
      :cols="cols"
      :rows="rows"
      :focus-id="focusId"
      :state="filtered.length ? 'normal' : 'empty'"
      :summary="`${filtered.length} gerileyen sayfa · ${lost} tıklama kaybı`"
      :count-label="`${rows.length} / ${filtered.length} satır`"
      :more-label="filtered.length > limit ? `Daha fazla göster (${filtered.length - limit} kaldı)` : ''"
      empty-label="Aramaya uyan ürün yok"
      @row="store.openProduct($event)"
      @action="store.openProduct($event.id)"
      @more="limit += 30"
    />
  </ToolShell>
</template>
