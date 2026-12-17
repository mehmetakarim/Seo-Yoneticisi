<script setup lang="ts">
/**
 * SEO araç ekranlarının ortak kabuğu: kaydırma alanı, hata bandı ve iki boş durum.
 *
 * Neden: beş araç ekranı da aynı üç soruyu cevaplamak zorunda — "analiz hiç çalıştı mı?",
 * "çalıştıysa bu araç için satır var mı?", "hata mı oldu?". Her ekrana ayrı yazılsaydı beş
 * kopya olurdu; üstelik en kritik olanı (analiz yok) yanlış yazmak boş ekran demek — bu
 * uygulamada v0.5.9'da yaşanmış bir saha hatası (kullanıcı "ekran bomboş" diye bildirdi).
 */
import { onMounted, ref } from "vue";
import { useStore } from "../../store";
import Icon from "../Icon.vue";

defineProps<{
  /** Analiz var ama BU araç için satır yok. */
  empty: boolean;
  /** O durumda ne yazacağı — araca özel, çünkü "satır yok" her araçta farklı şey demek. */
  emptyText: string;
  searchPlaceholder?: string;
}>();

const query = defineModel<string>("query", { default: "" });
const store = useStore();
const loadingCache = ref(!store.opportunity);

/**
 * ⚠️ Önbellek yüklemesi KABUKTA, tek yerde.
 *
 * Önce yalnızca Fırsatlar ekranında vardı; Yükselmeye yakın / Yarışan sayfalar / Düşüşte
 * olanlar / Satışta olmayanlar ekranlarında YOKTU. Uygulamayı açıp doğrudan o ekranlardan
 * birine giden kullanıcı "Henüz analiz çalıştırılmadı" görüyordu — oysa analiz veritabanında
 * duruyordu. (Aynı hata asistan ekranında da çıkmıştı; oraya ayrı yazmak yerine buraya
 * koymak beşini birden çözüyor.)
 */
onMounted(async () => {
  try {
    if (!store.opportunity) await store.loadOpportunityCache();
  } finally {
    loadingCache.value = false;
  }
});
</script>

<template>
  <div class="page om-scroll">
    <div class="report-toolbar">
      <div class="report-source">
        <button type="button" class="report-back" @click="store.page = 'overview'">
          <Icon name="arrowRight" :size="14" aria-hidden="true" /> Genel Bakış
        </button>
        <span v-if="store.opportunity">Search Console · {{ store.opportunity.days }} günlük analiz</span>
      </div>
      <div v-if="store.opportunity && !empty" class="report-controls">
        <label v-if="searchPlaceholder" class="report-search">
          <Icon name="search" :size="15" aria-hidden="true" />
          <input v-model="query" class="fx" type="search" :aria-label="searchPlaceholder" :placeholder="searchPlaceholder" />
        </label>
        <slot name="filters" />
      </div>
    </div>
    <!-- Hata kalıcı gösterilir: toast kaybolur, kullanıcı sebebi göremez. -->
    <div v-if="store.opportunityError" class="err" role="alert">
      <Icon name="alert" :size="14" />
      <span>{{ store.opportunityError }}</span>
    </div>

    <!-- Analiz hiç çalıştırılmamış: sessiz boş ekran bırakma, nereye gideceğini söyle. -->
    <div v-if="!store.opportunity && !store.opportunityBusy && !loadingCache" class="clean big">
      <Icon name="search" :size="26" :stroke-width="1.6" style="color: var(--c-soft)" />
      <p class="c-title">Henüz analiz çalıştırılmadı</p>
      <p class="c-sub">
        Tüm raporlar aynı Search Console analizini kullanır. Analizi Genel Bakış’tan çalıştırın.
      </p>
    </div>

    <div v-else-if="!store.opportunity" class="clean big">
      <Icon name="loader" :size="22" :stroke-width="2.2" class="spin" style="color: var(--accent)" />
      <p class="c-sub">{{ loadingCache ? "Kayıtlı analiz aranıyor…" : "Search Console verisi alınıyor…" }}</p>
    </div>

    <div v-else-if="empty" class="clean">
      <Icon name="check" :size="16" :stroke-width="2.4" style="color: var(--green)" />
      {{ emptyText }}
    </div>

    <slot v-else />
  </div>
</template>

<style scoped>
.page {
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  padding: 18px clamp(12px, 2vw, 28px) 28px;
}
.report-toolbar, .report-source {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px 12px;
}
.report-toolbar { justify-content: space-between; margin-bottom: 14px; }
.report-source { font-size: 12px; color: var(--c-mid); }
.report-back, .report-search input, .report-controls :deep(select) {
  min-height: 35px;
  border-radius: 8px;
  border: 1px solid var(--c-border);
  background: var(--c-input);
  color: var(--c-text);
  font-size: 12.5px;
}
.report-back { display: inline-flex; align-items: center; gap: 6px; padding-inline: 9px; cursor: pointer; }
.report-back:hover { background: var(--c-hover); }
.report-back :is(svg, bl-icon) { transform: rotate(180deg); }
.report-back:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.report-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 200px;
  min-width: 0;
  max-width: 260px;
  margin-inline-start: auto;
}
.report-controls:has(> select) {
  flex-basis: 300px;
  max-width: 454px;
}
.report-search { position: relative; display: flex; flex: 1 1 0; min-width: 0; }
.report-search :is(svg, bl-icon) { position: absolute; left: 9px; top: 10px; color: var(--c-mid); pointer-events: none; }
.report-search input { width: 100%; min-width: 0; padding: 0 8px 0 30px; }
.report-controls :deep(select) { flex: 0 1 186px; min-width: 0; max-width: 48%; padding-inline: 9px; }
/* Bölmeden önceki Fırsatlar ekranıyla birebir aynı — görsel bir sapma olmasın. */
.err {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 14px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--warn-text);
  background: var(--warn-bg);
  border: 1px solid var(--warn-border);
  border-radius: 9px;
}
.clean {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 16px 18px;
  font-size: 12.5px;
  color: var(--c-mid);
  background: var(--ok-soft-bg);
  border-radius: 11px;
}
/* "Analiz hiç çalışmadı" hâli: yeşil kutu değil, sakin bir boş ekran. */
.clean.big {
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  padding: 64px 26px;
  background: transparent;
  color: var(--c-soft);
  text-align: center;
}
.c-title {
  margin: 6px 0 0;
  font-size: 14px;
  font-weight: 620;
  color: var(--c-text);
}
.c-sub {
  margin: 0;
  max-width: 420px;
  line-height: 1.6;
}
</style>
