<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import type { Page } from "../../navigation";
import { teamGscMode } from "../../teamGsc";
import { useStore } from "../../store";
import { useProductMoney } from "../../productMoney";
import Icon from "../Icon.vue";

const store = useStore();
const report = computed(() => store.opportunity);
const outcome = computed(() => store.outcomeSummary);
const loadingCache = ref(!report.value);
const teamMode = computed(() => teamGscMode());
const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 2 });

onMounted(async () => {
  void store.loadOutcomes();
  try {
    if (!report.value) await store.loadOpportunityCache();
  } finally {
    loadingCache.value = false;
  }
});

const days = computed(() => report.value?.days || 90);
const analyzed = computed(() => report.value?.analyzed_at?.replace("T", " ").slice(0, 16) || "");
const coverage = computed(() => {
  const total = report.value?.total_products ?? 0;
  const matched = report.value?.matched ?? 0;
  return total > 0 ? Math.min(1, matched / total) : null;
});

function ratio(clicks: number, impressions: number) {
  return impressions > 0 ? clicks / impressions : null;
}

function relativeChange(current: number, previous: number | undefined) {
  if (previous === undefined || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

function signed(value: number) {
  return (value > 0 ? "+" : "") + decimal.format(value);
}

const metrics = computed(() => {
  const performance = report.value?.performance;
  if (!performance) return [];
  const { current, previous } = performance;
  const ctr = ratio(current.clicks, current.impressions);
  const priorCtr = previous ? ratio(previous.clicks, previous.impressions) : null;
  return [
    { name: "Tıklama", value: number.format(current.clicks), delta: relativeChange(current.clicks, previous?.clicks), unit: "%", icon: "trendUp" },
    { name: "Gösterim", value: number.format(current.impressions), delta: relativeChange(current.impressions, previous?.impressions), unit: "%", icon: "eye" },
    { name: "Tıklama oranı", value: ctr === null ? "—" : percent.format(ctr), delta: ctr === null || priorCtr === null ? null : (ctr - priorCtr) * 100, unit: " yp", icon: "chartLine" },
  ];
});

/** Kâr gözü: rapordaki ürünlerden kaçı dönemde satış yaptı ve ne kadar kâr bıraktı. */
const money = useProductMoney(days);
type ReportLink = { page: Page; title: string; icon: string; count: number | null; signal: string; next: string; skus?: string[] };
const reports = computed<ReportLink[]>(() => {
  const data = report.value;
  if (!data) return [];
  const missed = (data.opportunities ?? []).reduce((sum, row) => sum + row.missed_clicks, 0);
  const lost = (data.decay ?? []).reduce((sum, row) => sum + row.clicks_lost, 0);
  return [
    { page: "eol", title: "Satışta olmayanlar", icon: "archive", count: data.eol?.length ?? 0, signal: number.format(data.eol_clicks ?? 0) + " tıklama", next: "Trafik alan katalog dışı adresleri incele" },
    { page: "decay", title: "Düşüşte olanlar", icon: "trendDown", count: data.decay?.length ?? 0, signal: number.format(lost) + " tıklama kaybı", next: "Önceki döneme göre gerileyen ürünleri incele", skus: (data.decay ?? []).map((row) => row.sku) },
    { page: "opportunities", title: "Fırsatlar", icon: "search", count: data.opportunities?.length ?? 0, signal: number.format(missed) + " tahmini ek tıklama", next: "Konumuna göre düşük CTR alan ürünleri bul", skus: (data.opportunities ?? []).map((row) => row.sku) },
    { page: "striking", title: "Yükselmeye yakın", icon: "trendUp", count: data.striking?.length ?? 0, signal: "4–20. sıra", next: "İyileştirilebilecek ürün sorgularını seç", skus: (data.striking ?? []).map((row) => row.sku) },
    { page: "cannibal", title: "Yarışan sayfalar", icon: "split", count: data.cannibalization?.length ?? 0, signal: "Ortak sorgular", next: "Aynı sorguda görünen adresleri karşılaştır" },
    { page: "contentgap", title: "İçerik açığı", icon: "fileText", count: data.content_gaps?.length ?? null, signal: "Arama niyeti", next: "Sorguyla daha iyi eşleşecek sayfayı belirle" },
  ];
});

const outcomeRows = computed(() => {
  const data = outcome.value;
  if (!data) return [];
  return [
    { name: "İyileşen", value: data.improved, tone: "positive" },
    { name: "Benzer kalan", value: data.flat, tone: "" },
    { name: "Gerileyen", value: data.worse, tone: "negative" },
    { name: "Ölçüm bekleyen", value: data.measuring, tone: "" },
    { name: "Verisi yetersiz", value: data.insufficient ?? 0, tone: "" },
  ];
});

function openGscSettings() {
  store.settingsTarget = "gsc";
  store.page = "settings";
}
</script>

<template>
  <div class="seo-overview om-scroll">
    <div class="overview-layout">
      <header class="overview-heading">
        <div>
          <h2>Organik arama performansı</h2>
          <div class="analysis-meta">
            <span><Icon name="chartLine" :size="14" aria-hidden="true" /> Google Search Console</span>
            <span v-if="report"><Icon name="calendarClock" :size="14" aria-hidden="true" /> {{ days }} günlük analiz</span>
            <span v-if="analyzed">Son analiz {{ analyzed }}</span>
          </div>
        </div>
        <bl-button icon="change" :disabled="store.opportunityBusy || loadingCache" @bl-click="store.runOpportunityAnalysis()" :loading="store.opportunityBusy">{{ store.opportunityBusy ? "Analiz çalışıyor…" : report ? "Analizi yenile" : "Analizi çalıştır" }}</bl-button>
      </header>

      <div v-if="store.opportunityError" class="overview-error" role="alert">
        <Icon name="alert" :size="16" aria-hidden="true" /><span>{{ store.opportunityError }}</span>
        <bl-button v-if="!teamMode" variant="secondary" kind="neutral" @bl-click="openGscSettings">Search Console ayarları</bl-button>
      </div>

      <div v-if="!report" class="overview-empty">
        <Icon :name="loadingCache || store.opportunityBusy ? 'loader' : 'search'" :size="24" :class="{ spin: loadingCache || store.opportunityBusy }" aria-hidden="true" />
        <h3>{{ loadingCache ? "Kayıtlı analiz aranıyor…" : store.opportunityBusy ? "Search Console verisi alınıyor…" : "İlk analizi çalıştır" }}</h3>
        <p v-if="!loadingCache && !store.opportunityBusy">Analiz tamamlandığında performans özeti ve ilgili raporlar burada görünür.</p>
      </div>

      <section v-if="report" class="overview-card performance" aria-labelledby="performance-title">
        <header class="overview-card-head">
          <h3 id="performance-title">Dönem özeti</h3>
          <span>{{ metrics.length ? "Search Console sayfa verileri" : "Kayıtlı analiz" }}</span>
        </header>
        <div class="metric-grid">
          <div v-for="metric in metrics" :key="metric.name" class="overview-metric">
            <div class="metric-label"><Icon :name="metric.icon" :size="15" aria-hidden="true" /> {{ metric.name }}</div>
            <strong>{{ metric.value }}</strong>
            <span v-if="metric.delta !== null" class="metric-detail" :class="metric.delta > 0 ? 'positive' : metric.delta < 0 ? 'negative' : ''">
              {{ signed(metric.delta) }}{{ metric.unit }} · önceki döneme göre
            </span>
            <span v-else class="metric-detail">Önceki dönem karşılaştırması yok</span>
          </div>
          <div class="overview-metric coverage">
            <div class="metric-label"><Icon name="box" :size="15" aria-hidden="true" /> GSC verisiyle eşleşen ürün</div>
            <strong>{{ number.format(report.matched) }}<small> / {{ number.format(report.total_products) }}</small></strong>
            <div v-if="coverage !== null" class="coverage-bar" aria-hidden="true"><div :style="{ width: coverage * 100 + '%' }"></div></div>
            <span v-if="coverage !== null" class="metric-detail">{{ percent.format(coverage) }} katalog eşleşmesi</span>
          </div>
        </div>
        <p class="performance-note">
          {{ metrics.length
            ? "Metrikler, Search Console’un döndürdüğü sayfa satırlarından hesaplanır. Yakın günlerdeki veriler sonradan güncellenebilir."
            : "Tıklama, gösterim ve tıklama oranı özeti için analizi yenile." }}
        </p>
      </section>

      <div class="overview-details" :class="{ 'outcomes-only': !report }">
        <section v-if="report" class="overview-card" aria-labelledby="reports-title">
          <header class="overview-card-head">
            <h3 id="reports-title">İncelenecek raporlar</h3>
            <span v-if="money.ready.value">Ortadaki sütun: rapordaki ürünlerin {{ days }} günlük satışı ve tahmini kârı</span>
          </header>
          <bl-table class="dense report-table">
            <bl-table-body>
              <bl-table-row v-for="item in reports" :key="item.page" class="report-row" @click="store.page = item.page">
                <bl-table-cell><span class="report-line">
            <span class="report-icon"><Icon :name="item.icon" :size="16" aria-hidden="true" /></span>
            <span class="report-label"><strong>{{ item.title }}</strong><small>{{ item.next }}</small></span>
            <span v-if="money.ready.value" class="report-money">{{ item.skus ? money.lens(item.skus).text : "" }}</span>
            <span class="report-signal"><strong>{{ item.signal }}</strong><small>{{ item.count === null ? "Analiz bekliyor" : number.format(item.count) + " sonuç" }}</small></span>
            </span></bl-table-cell>
              </bl-table-row>
            </bl-table-body>
          </bl-table>
        </section>

        <section class="overview-card" aria-labelledby="outcomes-title">
          <header class="overview-card-head"><h3 id="outcomes-title">Mağaza değişiklikleri</h3></header>
          <div class="outcome-content">
            <template v-if="outcome?.snapshots">
              <div class="outcome-number">{{ number.format(outcome.measured_events) }} <span>takip edilen işlem</span></div>
              <p v-if="outcome.improved + outcome.worse > 0" class="metric-detail">
                <b :class="outcome.net_delta_clicks > 0 ? 'positive' : outcome.net_delta_clicks < 0 ? 'negative' : ''">{{ signed(outcome.net_delta_clicks) }}</b>
                tıklama · iyileşen ve gerileyen işlemlerin dönem farkı
              </p>
              <dl class="outcome-list">
                <div v-for="item in outcomeRows" :key="item.name"><dt>{{ item.name }}</dt><dd :class="item.tone">{{ number.format(item.value) }}</dd></div>
              </dl>
              <p class="metric-detail">{{ number.format(outcome.snapshots) }} ölçüm dönemi · ilk kayıt {{ outcome.oldest_window }}</p>
            </template>
            <p v-else class="metric-detail">İşlem öncesi ve sonrasını karşılaştırmak için Search Console geçmişini getir.</p>
            <bl-button v-if="!outcome?.snapshots || teamMode" variant="secondary" kind="neutral" icon="clock" class="history-action" :disabled="store.seedBusy" @bl-click="store.seedMetricHistory()" :loading="store.seedBusy">{{ store.seedBusy ? "Geçmiş getiriliyor…" : outcome?.snapshots ? "Geçmişi tamamla" : "Geçmişi getir" }}</bl-button>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.seo-overview { flex: 1; min-height: 0; min-width: 0; overflow: auto; container: seo-overview / inline-size; }
.overview-layout { max-width: 1450px; margin-inline: auto; padding: 24px clamp(16px, 2.4cqi, 32px) 32px; display: grid; gap: 16px; }
.overview-heading { display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px 20px; margin-bottom: 2px; }
.overview-heading h2 { margin: 0; font-size: var(--bl-font-size-2xl); letter-spacing: -0.024em; line-height: 1.2; font-weight: var(--bl-font-weight-semibold); }
.analysis-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; margin-top: 8px; font-size: var(--bl-font-size-s); color: var(--c-mid); }
.analysis-meta span { display: inline-flex; align-items: center; gap: 4px; }
.seo-overview button:focus-visible { outline: 2px solid var(--badge-bekliyor-c); outline-offset: 2px; }
.overview-card { min-width: 0; border: 1px solid var(--c-border); border-radius: var(--bl-border-radius-l); background: var(--c-card); }
.overview-card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px 16px; flex-wrap: wrap; padding: 12px 16px; border-bottom: 1px solid var(--c-border-soft); }
.overview-card-head h3 { margin: 0; font-size: var(--bl-font-size-m); font-weight: var(--bl-font-weight-semibold); }
.overview-card-head > span { font-size: var(--bl-font-size-s); color: var(--c-mid); }
.metric-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.overview-metric { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 0; padding: 12px 16px; border-right: 1px solid var(--c-border-soft); }
.overview-metric:last-child { border-right: 0; }
.metric-label { display: flex; align-items: center; gap: 8px; color: var(--c-mid); font-size: var(--bl-font-size-s); }
.metric-label :is(svg, bl-icon) { flex: none; color: var(--badge-bekliyor-c); }
.overview-metric > strong { font-size: clamp(18px, 2.2cqi, 28px); line-height: 1.22; letter-spacing: -0.022em; overflow-wrap: anywhere; }
.overview-metric strong small { font-size: var(--bl-font-size-m); color: var(--c-mid); font-weight: var(--bl-font-weight-medium); }
.overview-metric:only-child { grid-column: 1 / -1; }
.coverage-bar { width: 100%; max-width: 164px; height: 4px; border-radius: var(--bl-border-radius-s); background: var(--c-track); overflow: hidden; }
.coverage-bar > div { height: 100%; background: var(--accent); }
.metric-detail, .performance-note { margin: 0; font-size: var(--bl-font-size-s); line-height: 1.45; color: var(--c-mid); }
.performance-note { padding: 8px 16px 8px; border-top: 1px solid var(--c-border-soft); }
.overview-details { display: grid; grid-template-columns: minmax(0, 2fr) minmax(240px, 1fr); align-items: start; gap: 16px; }
.overview-details.outcomes-only { grid-template-columns: minmax(0, 1fr); }
.report-row { cursor: pointer; }
.report-line { display: flex; align-items: center; gap: var(--bl-size-xs); width: 100%; }
.report-line:last-child { border-radius: 0 0 11px 11px; border-bottom: none; }
.report-line:hover { background: var(--c-hover); }
.report-icon { width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--bl-border-radius-l); background: var(--accent-tint); color: var(--badge-bekliyor-c); }
.report-label, .report-signal { display: grid; min-width: 0; gap: 4px; }
.report-label strong, .report-signal strong { font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-semibold); }
.report-label { flex: 1 1 0; }
.report-money { flex: 0 1 auto; min-width: 150px; font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-medium); color: var(--green); font-variant-numeric: tabular-nums; }
.report-signal { flex: 0 0 150px; text-align: right; font-variant-numeric: tabular-nums; }
.report-line small { font-size: var(--bl-font-size-s); color: var(--c-mid); }
.report-arrow { color: var(--c-mid); }
.outcome-content { display: grid; gap: 12px; padding: 12px 16px; }
.outcome-number { font-size: var(--bl-font-size-2xl); font-weight: var(--bl-font-weight-semibold); font-variant-numeric: tabular-nums; }
.outcome-number span { color: var(--c-mid); font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-medium); }
.outcome-list { margin: 0; }
.outcome-list > div { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--c-border-soft); font-size: var(--bl-font-size-s); }
.outcome-list dt { color: var(--c-mid); }
.outcome-list dd { margin: 0; font-weight: var(--bl-font-weight-semibold); font-variant-numeric: tabular-nums; }
.history-action { justify-self: start; }
.positive { color: var(--green); }
.negative { color: var(--red); }
.overview-error { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 12px 16px; border: 1px solid var(--warn-border); border-radius: var(--bl-border-radius-l); background: var(--warn-bg); color: var(--warn-text); font-size: var(--bl-font-size-s); overflow-wrap: anywhere; }
.overview-error > span { flex: 1 1 230px; }
.overview-empty { text-align: center; display: grid; justify-items: center; gap: 8px; padding: 40px 20px; border: 1px solid var(--c-border); border-radius: var(--bl-border-radius-l); background: var(--c-card); }
.overview-empty :is(svg, bl-icon) { color: var(--badge-bekliyor-c); }
.overview-empty h3, .overview-empty p { margin: 0; }
.overview-empty h3 { font-size: var(--bl-font-size-l); }
.overview-empty p { color: var(--c-mid); font-size: var(--bl-font-size-m); line-height: 1.5; }
@container seo-overview (max-width: 790px) {
  .overview-details { grid-template-columns: minmax(0, 1fr); }
  .metric-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .overview-metric:nth-child(even) { border-right: 0; }
  .overview-metric:nth-child(n+3) { border-top: 1px solid var(--c-border-soft); }
}
@container seo-overview (max-width: 440px) {
  .report-line { grid-template-columns: 30px minmax(0, 1fr) 15px; }
  .report-signal { grid-column: 2; grid-row: 2; display: flex; flex-wrap: wrap; gap: 8px; text-align: left; }
  .report-arrow { grid-column: 3; grid-row: 1; }
}
</style>
