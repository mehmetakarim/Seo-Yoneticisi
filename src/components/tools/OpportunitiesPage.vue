<script setup lang="ts">
/**
 * Fırsatlar — "önce hangi ürüne bakmalıyım?"
 *
 * Katalogdaki ürünler arasında elle seçim yapmak yerine, Google Search Console verisiyle
 * emeğin en çok getiri sağlayacağı ürünleri sıralar. Sıralama ölçütü soyut bir puan değil
 * **kaçırılan tıklama**: "bu sayfa, konumunun getirmesi gereken tıklamanın kaçını alamıyor".
 *
 * "Google'da görünmeyenler" de burada duruyor (ayrı bir araç ekranı değil): aynı soruyu
 * cevaplıyor — hangi üründe emek harcayayım — ve tek haneli bir liste; kendi ekranını hak
 * edecek kadar büyük değil. Yine de ayrı bir bölüm, çünkü çözümü farklı: bu bir meta işi
 * değil, indeksleme işi.
 */
import { computed, onMounted, ref, watch } from "vue";
import { useStore } from "../../store";
import { workState, type Opportunity, type OpportunityReason, type WorkState } from "../../types";
import AnalysisSection from "../AnalysisSection.vue";
import ToolShell from "./ToolShell.vue";
import { useProductMoney } from "../../productMoney";
import { useRowFocus } from "../../useRowFocus";
import { useReportSearch } from "../../useReportSearch";
import SeoTable, { type Chip, type TableCol, type TableRow } from "./SeoTable.vue";

const store = useStore();
const report = computed(() => store.opportunity);
onMounted(() => void store.loadOutcomes());
const all = computed<Opportunity[]>(() => report.value?.opportunities ?? []);
const { search, filtered: searched } = useReportSearch(all, (row) => [row.name, row.sku, row.category, row.brand]);

// --- Filtreler ---
// Tamamen istemcide: 60 satır için sunucuya gitmek gereksiz gecikme olurdu.
const workFilter = ref<WorkState | "all">("all");
const reasonFilter = ref<OpportunityReason | "all">("all");
/** Kategori veya marka kesiti — "cat:Notebook" / "brand:Lenovo" biçiminde. */
const sliceFilter = ref<string>("");
/** bl-select boş değeri seçili gösteremediği için "hepsi" seçeneğinin değeri. */
const ALL = "__all";

const filtered = computed(() =>
  searched.value.filter((o) => {
    if (workFilter.value !== "all" && workState(o) !== workFilter.value) return false;
    if (reasonFilter.value !== "all" && o.reason !== reasonFilter.value) return false;
    if (sliceFilter.value) {
      const [kind, val] = sliceFilter.value.split(/:(.*)/s);
      if (kind === "cat" && (o.category || "") !== val) return false;
      if (kind === "brand" && (o.brand || "") !== val) return false;
    }
    return true;
  }),
);

const anyFilter = computed(
  () => workFilter.value !== "all" || reasonFilter.value !== "all" || !!sliceFilter.value || !!search.value.trim(),
);
function clearFilters() {
  workFilter.value = "all";
  reasonFilter.value = "all";
  sliceFilter.value = "";
  search.value = "";
}

/** Sayaçlar tüm listeden hesaplanır — filtre uygulanınca sayılar değişip kafa karıştırmasın. */
const workCounts = computed(() => {
  const c = { untouched: 0, partial: 0, worked: 0 };
  for (const o of all.value) c[workState(o)]++;
  return c;
});
const reasonCounts = computed(() => {
  const c: Record<string, number> = { second_page: 0, no_clicks: 0, low_ctr: 0 };
  for (const o of all.value) c[o.reason]++;
  return c;
});

/** Kaçırılan tıklamaya göre en büyük kesitler — nereye toplu odaklanılacağını gösterir. */
function slices(key: "category" | "brand") {
  const m = new Map<string, { n: number; missed: number }>();
  for (const o of all.value) {
    const k = o[key] || "";
    const cur = m.get(k) ?? { n: 0, missed: 0 };
    cur.n++;
    cur.missed += o.missed_clicks;
    m.set(k, cur);
  }
  return [...m.entries()]
    .sort((a, b) => b[1].missed - a[1].missed)
    .map(([name, v]) => ({ name, ...v }));
}
const categories = computed(() => slices("category"));
const brands = computed(() => slices("brand"));

const WORK: Record<WorkState, { label: string; badge: string; tip: string }> = {
  untouched: {
    label: "Dokunulmamış",
    badge: "eksik",
    tip: "Bu ürün için henüz meta veya açıklama üretilmemiş — en hızlı kazanç burada.",
  },
  partial: {
    label: "Kısmen",
    badge: "hatali",
    tip: "Meta veya açıklamadan yalnızca biri üretilmiş.",
  },
  worked: {
    label: "Çalışıldı",
    badge: "tamamlandi",
    tip: "Meta ve açıklama üretilmiş ama sayfa hâlâ fırsat listesinde — yani üretim sonuç vermemiş. Hedef kelimeyi gözden geçirmek gerekebilir.",
  },
};

/** Sebep → mevcut rozet token'ı. Yeni renk uydurulmuyor; anlam eşlemesi bilinçli:
 *  kırmızı = hiç tıklanmıyor (en kötü), amber = meta çalışması, mavi = konum işi. */
const REASON: Record<OpportunityReason, { label: string; badge: string; tip: string }> = {
  no_clicks: {
    label: "Tıklama yok",
    badge: "eksik",
    tip: "Gösterim alıyor ama hiç tıklanmıyor — başlık ve açıklama ilgi çekmiyor.",
  },
  low_ctr: {
    label: "Düşük CTR",
    badge: "hatali",
    tip: "İlk sayfada ama tıklama oranı konumunun beklenenin çok altında — meta çalışması gerekiyor.",
  },
  second_page: {
    label: "İkinci sayfa",
    badge: "bekliyor",
    tip: "11–20. sırada. İlk sayfaya çıkmak için küçük bir iyileştirme yeterli olabilir.",
  },
};

/** Kâr sütunu: ürünün analiz dönemindeki tahmini kârı (USD). Tıklama aynı, para farklı olabilir. */
const money = useProductMoney(computed(() => store.opportunity?.days ?? 90));

const cols: TableCol[] = [
  { key: "name", label: "Ürün", type: "text" },
  { key: "durum", label: "Durum", type: "badge" },
  { key: "imp", label: "Gösterim", type: "num" },
  { key: "clk", label: "Tıklama", type: "num" },
  { key: "ctr", label: "CTR", type: "pct" },
  { key: "pos", label: "Konum", type: "num" },
  // Başlık kısa: "Kâr" sütunu eklenince tablo 1200px pencerede yatay kaydırmaya düşüyordu.
  { key: "miss", label: "Ek tıklama", type: "num", emphasis: "up" },
  { key: "kar", label: "Kâr", type: "num" },
  { key: "sebep", label: "Sebep", type: "badge" },
  // Ölçüm omurgası (Faz Ö): gönderim sonrası ne olduğu. Rozet sütunu Faz B'de hazırdı,
  // ekran yalnızca bu satırı ve `sonuc` rozetini ekliyor.
  { key: "sonuc", label: "Sonuç", type: "badge" },
  { key: "act", label: "İşlem", type: "actions" },
];

/** Bugün kuyruğundan gelen odak satırı. Bu ekran kırpmıyor, sınır gerekmiyor. */
const focusId = useRowFocus("opportunities", () => []);
watch(focusId, (id) => { if (id) clearFilters(); });

const rows = computed<TableRow[]>(() =>
  filtered.value.map((o) => {
    const w = WORK[workState(o)];
    const r = REASON[o.reason];
    return {
      id: o.sku,
      selected: o.sku === focusId.value,
      name: o.name,
      sub: o.sku,
      badges: {
        durum: { label: w.label, tone: w.badge, tip: w.tip },
        sebep: { label: r.label, tone: r.badge, tip: r.tip },
        // Rozet yoksa "—": bu ürün için mağazaya gönderim kaydı yok, ölçülemiyor.
        sonuc: store.outcomeBadges[o.sku]
          ? {
              label: store.outcomeBadges[o.sku].label,
              tone: store.outcomeBadges[o.sku].tone,
              tip: store.outcomeBadges[o.sku].tip,
            }
          : { label: "—", tone: "tamamlandi", tip: "Mağazaya gönderim kaydı yok — ölçülemiyor" },
      },
      values: {
        imp: Math.round(o.impressions),
        clk: Math.round(o.clicks),
        ctr: `%${pct(o.ctr)}`,
        pos: o.position.toFixed(1),
        miss: Math.round(o.missed_clicks),
        kar: money.cell(o.sku),
      },
      actions: [{ key: "open" as const }],
    };
  }),
);

/**
 * Kesit çipi: aynı kesite ikinci tıklama filtreyi kaldırır.
 *
 * 🔴 **Rozetteki sayı ÜRÜN ADEDİ** — eskiden kaçırılan tıklamaydı ve saha hatasına yol açtı:
 * "Creality 24" görüp tıklayan kullanıcı 24 satır bekliyor, 5 satır geliyordu. Aynı görünen
 * rozetin bir satırda tıklama, diğerinde ürün sayısı göstermesi tutarsızlıktı.
 * Sıralama hâlâ kaçırılan tıklamaya göre (öncelik mantığı korunuyor), o bilgi ipucunda.
 */

/**
 * Üst şeritteki çip satırları. Eskiden iş durumu ve sebep tek satırda, aralarında görünmez
 * bir ayraçla duruyordu; ayrı ve ETİKETLİ satırlar hem daha okunur hem kesitlerle tutarlı.
 */
const chipRows = computed(() => [
  {
    label: "İş durumu",
    items: [
      { label: "Hepsi", count: all.value.length, active: workFilter.value === "all",
        onClick: () => (workFilter.value = "all") },
      ...(["untouched", "partial", "worked"] as const).map((w) => ({
        label: WORK[w].label,
        count: workCounts.value[w],
        tip: WORK[w].tip,
        active: workFilter.value === w,
        onClick: () => (workFilter.value = workFilter.value === w ? "all" : w),
      })),
    ] as Chip[],
  },
  {
    label: "Sebep",
    items: [
      ...(["low_ctr", "no_clicks", "second_page"] as const).map((r) => ({
        label: REASON[r].label,
        count: reasonCounts.value[r],
        tip: REASON[r].tip,
        active: reasonFilter.value === r,
        onClick: () => (reasonFilter.value = reasonFilter.value === r ? "all" : r),
      })),
      ...(anyFilter.value
        ? [{ label: "Filtreyi temizle", onClick: () => clearFilters() } as Chip]
        : []),
    ] as Chip[],
  },
]);

const totalMissed = computed(() =>
  Math.round(filtered.value.reduce((s, o) => s + o.missed_clicks, 0)),
);

/**
 * Özet satırı. ⚠️ Eskiden ürün sayısı TÜM listeden, tıklama FİLTRELİ listeden okunuyordu —
 * "51 fırsat · 24 tıklama" gibi iki farklı kümeden gelen bir cümle çıkıyordu. İkisi de aynı
 * kümeden; filtre varsa toplam ayrıca söyleniyor.
 */
const summary = computed(() =>
  `${filtered.value.length} fırsat · ${totalMissed.value} tahmini ek tıklama`,
);

/** "Google'da görünmeyenler" — meta işi değil indeksleme işi, o yüzden ayrı bölüm. */
const invisibleCols: TableCol[] = [
  { key: "name", label: "Ürün", type: "text" },
  { key: "act", label: "İşlem", type: "actions", w: "70px" },
];
const invisible = computed(() => report.value?.invisible ?? []);
const { filtered: searchedInvisible } = useReportSearch(invisible, (row) => [row.name, row.sku, row.url], search);
const invisibleRows = computed<TableRow[]>(() =>
  searchedInvisible.value.map((p) => ({
    id: p.sku,
    name: p.name,
    sub: p.sku,
    actions: [{ key: "open" as const }],
  })),
);
const pct = (n: number) => (n * 100).toFixed(1).replace(".", ",");
</script>

<template>
  <ToolShell
    v-model:query="search"
    search-placeholder="Ürün, SKU, kategori veya marka ara"
    :empty="!all.length && !report?.invisible?.length"
    empty-text="Fırsat bulunamadı — Google'da bulunan ürünlerin tamamı konumuna göre beklenen performansta."
  >
    <template #filters>
      <bl-select v-if="all.length" title="Kategori veya marka filtresi" :value="sliceFilter || ALL"
        @bl-select="sliceFilter = $event.detail?.value === ALL ? '' : String($event.detail?.value ?? '')">
        <bl-select-option :value="ALL">Tüm kategori ve markalar</bl-select-option>
        <bl-select-option v-for="item in categories" :key="'cat:' + item.name" :value="'cat:' + item.name">
          Kategori: {{ item.name || 'Belirtilmemiş' }} · {{ item.n }}
        </bl-select-option>
        <bl-select-option v-for="item in brands" :key="'brand:' + item.name" :value="'brand:' + item.name">
          Marka: {{ item.name || 'Belirtilmemiş' }} · {{ item.n }}
        </bl-select-option>
      </bl-select>
    </template>
    <SeoTable
      v-if="all.length"
      :cols="cols"
      :rows="rows"
      :focus-id="focusId"
      :chip-rows="chipRows"
      :state="!rows.length ? 'empty' : 'normal'"
      :summary="summary"
      :count-label="`${rows.length} / ${all.length} satır`"
      empty-label="Bu filtrede fırsat yok"
      empty-hint="Filtreleri temizleyin veya başka bir kesit seçin."
      @row="store.openProduct($event)"
      @action="store.openProduct($event.id)"
    />

    <!-- Google'da hiç görünmeyenler: farklı bir iş, bilinçli olarak ayrı bölüm -->
    <AnalysisSection
      v-if="report?.invisible?.length"
      title="GSC verisiyle eşleşmeyenler"
      :count="invisibleRows.length"
    >
      <template #note>
        {{ report.days }} günlük Search Console verisinde eşleşen sayfa satırı bulunmayan ürünler.
      </template>
      <!-- ⚠️ Bu liste kendi `max-height: 260px` kaydırmasına sahipti: Fırsatlar ekranında
           sayfa + tablo + bu liste = ÜÇ kaydırma çubuğu oluyordu (saha geri bildirimi).
           Ortak bileşene alındı; kaydırma yalnızca sayfada. -->
      <SeoTable
        :cols="invisibleCols"
        :rows="invisibleRows"
        :state="invisibleRows.length ? 'normal' : 'empty'"
        empty-label="Aramaya uyan ürün yok"
        @row="store.openProduct($event)"
        @action="store.openProduct($event.id)"
      />
    </AnalysisSection>
  </ToolShell>
</template>
