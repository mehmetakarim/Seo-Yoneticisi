<script setup lang="ts">
/**
 * Yönetim Ekranı'nın görünümü — veriyi kendisi okumaz; `DashboardPage` hazır özetleri verir.
 * Ayrı durmasının nedeni: hesaplar ve görünüm, canlı bağlantı olmadan da denenebilsin.
 */
import { computed, ref, watch } from "vue";
import { targetPace, type AbandonedSummary, type PeriodTotals, type PipelineSummary, type SalesSummary } from "../../dashboard";
import type { SalesTarget } from "../../teamSales";
import Icon from "../Icon.vue";

const props = defineProps<{
  summary: SalesSummary; pipeline: PipelineSummary | null; abandoned: AbandonedSummary;
  target: SalesTarget; canEdit: boolean; saving: boolean; now: Date;
  /** Katalog okunamadıysa kâr hesaplanamaz. */
  costsReady: boolean; offline: boolean; lastSync: string;
}>();
const emit = defineEmits<{ target: [value: number | null]; open: [page: "sales" | "quotes" | "today"] }>();

const tl = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
// Kâr ve hedef USD: fiyat ve maliyetler USD tutuluyor.
const usd = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const count = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 0 });
const pct1 = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 });
const money = (value: number, currency: string) => {
  try { return new Intl.NumberFormat("tr-TR", { style: "currency", currency: currency === "TL" ? "TRY" : currency, maximumFractionDigits: 0 }).format(value); }
  catch { return `${count.format(value)} ${currency}`; }
};
const monthName = computed(() => new Intl.DateTimeFormat("tr-TR", { month: "long" }).format(props.now));

/** Önceki döneme göre değişim; önceki dönem boşsa karşılaştırma yapılmaz. */
function change(current: number, previous: number) {
  return previous > 0 ? (current - previous) / previous : null;
}
const signed = (value: number) => `${value > 0 ? "+" : ""}${pct.format(value)}`;
const tone = (value: number | null) => value === null || value === 0 ? "" : value > 0 ? "positive" : "negative";

function profitText(period: PeriodTotals) {
  if (!props.costsReady) return "Katalog okunamadı";
  if (period.coverage === null || period.coverage === 0) return period.orders ? "Alış fiyatı bilinmiyor" : "Satış yok";
  return usd.format(period.profit);
}
function profitDetail(period: PeriodTotals) {
  if (!props.costsReady || !period.coverage) return "";
  const margin = period.margin === null ? "" : `Marj ${pct1.format(period.margin)}`;
  return period.coverage < 0.995 ? `${margin} · gelirin ${pct.format(period.coverage)} kadarı için` : margin;
}

const monthChange = computed(() => change(props.summary.month.revenue, props.summary.previousToDate.revenue));
const dayChange = computed(() => change(props.summary.today.revenue, props.summary.yesterday.revenue));
const basket = computed(() => props.summary.month.orders ? props.summary.month.revenue / props.summary.month.orders : null);

const pace = computed(() => props.target.monthly ? targetPace(props.summary.month.profit, props.target.monthly, props.now) : null);
const paceState = computed(() => {
  const value = pace.value;
  if (!value) return null;
  if (value.done >= 1) return { label: "Hedef tutuldu", tone: "tamamlandi" };
  return value.done >= value.expected ? { label: "Hedefin önünde", tone: "tamamlandi" }
    : value.done >= value.expected * 0.85 ? { label: "Hedefe yakın", tone: "bekliyor" } : { label: "Hedefin gerisinde", tone: "hatali" };
});
const perDay = computed(() => pace.value && pace.value.remaining > 0 ? pace.value.remaining / Math.max(1, pace.value.daysLeft + 1) : null);

/** Hedefin bugünkü marjla ne anlama geldiği — bilgi düğmesiyle açılır. */
const infoOpen = ref(false);
const insight = computed(() => {
  const month = props.summary.month, goal = props.target.monthly;
  if (!goal || !month.margin || month.margin <= 0 || month.netUsd <= 0) return null;
  const needed = goal / month.margin;
  return { netUsd: month.netUsd, margin: month.margin, needed, times: needed / month.netUsd, marginAtCurrent: goal / month.netUsd };
});
const editing = ref(false);
const draft = ref("");
watch(() => props.target.monthly, () => { editing.value = false; });
function startEdit() {
  draft.value = props.target.monthly ? String(Math.round(props.target.monthly)) : "";
  editing.value = true;
}
const parsed = computed(() => {
  const text = draft.value.replace(/[.\s₺]/g, "").replace(",", ".");
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 && value < 1e12 ? value : NaN;
});
function save() {
  if (Number.isNaN(parsed.value)) return;
  emit("target", parsed.value || null);
}

const peak = computed(() => Math.max(1, ...props.summary.daily.map((point) => point.revenue)));
const todayIndex = computed(() => props.now.getDate());
const maxProduct = computed(() => Math.max(1, ...props.summary.topProducts.map((row) => row.net)));
const maxCategory = computed(() => Math.max(1, ...props.summary.topCategories.map((row) => row.net)));
const conversion = computed(() => props.pipeline?.sent90 ? props.pipeline.converted90 / props.pipeline.sent90 : null);
</script>

<template>
  <div class="yonetim om-scroll">
    <div class="yonetim-duzen">
      <header class="baslik">
        <div>
          <h2>Satış özeti</h2>
          <div class="ust-bilgi">
            <span><Icon name="cart" :size="14" aria-hidden="true" /> Site siparişleri</span>
            <span v-if="lastSync"><Icon name="clock" :size="14" aria-hidden="true" /> Son eşitleme {{ lastSync }}</span>
            <bl-badge v-if="offline" size="small" class="tone-tamamlandi">Çevrimdışı · Bu cihazdaki son kayıtlar</bl-badge>
          </div>
        </div>
        <bl-button variant="secondary" kind="neutral" size="small" icon="report" @bl-click="emit('open', 'today')">Görevlere git</bl-button>
      </header>

      <section class="kart" aria-labelledby="y-satis">
        <header class="kart-bas"><h3 id="y-satis">Bugün ve {{ monthName }}</h3><span>Ciro TL, müşterinin ödediği toplam · kâr USD, tahmini</span></header>
        <div class="olcu-izgara">
          <div class="olcu">
            <div class="olcu-ad"><Icon name="trendUp" :size="15" aria-hidden="true" /> Bugünkü ciro</div>
            <strong>{{ tl.format(summary.today.revenue) }}</strong>
            <span class="olcu-not">{{ summary.today.orders }} sipariş<template v-if="dayChange !== null"> · <span :class="tone(dayChange)">düne göre {{ signed(dayChange) }}</span></template><template v-else> · dün {{ tl.format(summary.yesterday.revenue) }}</template></span>
          </div>
          <div class="olcu">
            <div class="olcu-ad"><Icon name="chartLine" :size="15" aria-hidden="true" /> Bugünkü kâr</div>
            <strong :class="{ negative: costsReady && summary.today.profit < 0 }">{{ profitText(summary.today) }}</strong>
            <span class="olcu-not">{{ profitDetail(summary.today) || "\u00a0" }}</span>
          </div>
          <div class="olcu">
            <div class="olcu-ad"><Icon name="trendUp" :size="15" aria-hidden="true" /> {{ monthName }} cirosu</div>
            <strong>{{ tl.format(summary.month.revenue) }}</strong>
            <span class="olcu-not">{{ summary.month.orders }} sipariş<template v-if="monthChange !== null"> · <span :class="tone(monthChange)">geçen ayın aynı gününe göre {{ signed(monthChange) }}</span></template></span>
          </div>
          <div class="olcu">
            <div class="olcu-ad"><Icon name="chartLine" :size="15" aria-hidden="true" /> {{ monthName }} kârı</div>
            <strong :class="{ negative: costsReady && summary.month.profit < 0 }">{{ profitText(summary.month) }}</strong>
            <span class="olcu-not">{{ profitDetail(summary.month) || "\u00a0" }}</span>
          </div>
        </div>
        <p class="kart-not">
          Kâr, ürünlerin KDV'siz ve indirimli geliri siparişin kendi kuruyla dolara çevrilip katalogdaki bugünkü alış fiyatı düşülerek tahmin edilir; kargo, komisyon ve vade farkı dahil değildir. Alış fiyatı girilmemiş, katalogda olmayan ya da alış fiyatı liste fiyatının %15'inden düşük görünen ürünler kâra girmez.
          <template v-if="basket !== null">{{ " " }}Ortalama sepet {{ tl.format(basket) }}.</template>
          <template v-if="summary.otherCurrency">{{ " " }}{{ summary.otherCurrency }} sipariş TL dışı olduğu için toplamlara girmedi.</template>
        </p>
      </section>

      <div class="iki">
        <section class="kart" aria-labelledby="y-hedef">
          <header class="kart-bas">
            <h3 id="y-hedef">Aylık kâr hedefi</h3>
            <span class="bas-sag">
              <bl-badge v-if="paceState" size="small" :class="`tone-${paceState.tone}`">{{ paceState.label }}</bl-badge>
              <bl-button v-if="target.monthly" size="small" variant="tertiary" kind="neutral" icon="info" label="Hedef ne anlama geliyor?"
                :aria-expanded="infoOpen" title="Hedef ne anlama geliyor?" @bl-click="infoOpen = !infoOpen"></bl-button>
            </span>
          </header>
          <div class="kart-ic">
            <p v-if="!target.ready" class="bos">Hedef için <code>20261229004700_team_profit_target_usd.sql</code> göçü bu Supabase projesinde henüz çalıştırılmadı.</p>
            <form v-else-if="editing" class="hedef-form" @submit.prevent="save">
              <bl-input label="Aylık kâr hedefi (USD)" label-fixed inputmode="numeric" :value="draft" placeholder="Örn. 20000"
                :invalid="Number.isNaN(parsed)" @bl-input="draft = $event.detail" @keydown.enter.prevent="save" />
              <div class="hedef-dugme">
                <bl-button size="small" :loading="saving" :disabled="saving || Number.isNaN(parsed)" @bl-click="save">Kaydet</bl-button>
                <bl-button size="small" variant="tertiary" kind="neutral" :disabled="saving" @bl-click="editing = false">Vazgeç</bl-button>
              </div>
              <small>Boş bırakıp kaydetmek hedefi kaldırır.</small>
            </form>
            <template v-else-if="pace && target.monthly">
              <div v-if="infoOpen" class="bilgi" role="note">
                <strong>Bu hedef bugünkü gidişle ne demek?</strong>
                <template v-if="insight">
                  <p>{{ monthName }} ayında ürünlerin KDV'siz geliri yaklaşık {{ usd.format(insight.netUsd) }}; bunun üzerinden {{ pct1.format(insight.margin) }} marjla {{ usd.format(summary.month.profit) }} kâr çıktı.</p>
                  <p>Aynı marjla {{ usd.format(target.monthly) }} kâr için ayda yaklaşık <b>{{ usd.format(insight.needed) }}</b> KDV'siz gelir gerekir; bu, bu ayki gelirin {{ count.format(insight.times) }} katı.</p>
                  <p>Gelir aynı kalırsa hedef için marjın {{ pct1.format(insight.marginAtCurrent) }} olması gerekir.</p>
                </template>
                <p v-else>Bu ay kârı hesaplanabilen satış olmadığı için karşılaştırma yapılamıyor.</p>
                <p class="soluk">Kâr tahmindir: alış fiyatı sipariş alınırken ürün kartından okunur; geçmiş siparişlerde bugünkü değerdir. Kargo, komisyon ve vade farkı dahil değildir.</p>
              </div>
              <div class="hedef-sayi"><strong>{{ pct.format(pace.done) }}</strong><span>{{ usd.format(summary.month.profit) }} / {{ usd.format(target.monthly) }}</span></div>
              <div class="hedef-cubuk" role="img" :aria-label="`Hedefin ${pct.format(pace.done)} kadarı tamamlandı; ayın ${pct.format(pace.expected)} kadarı geçti`">
                <div class="dolu" :style="{ width: Math.min(100, pace.done * 100) + '%' }"></div>
                <div class="beklenen" :style="{ left: pace.expected * 100 + '%' }"></div>
              </div>
              <dl class="satirlar">
                <div><dt>Ayın geçen kısmı</dt><dd>{{ pct.format(pace.expected) }}</dd></div>
                <div><dt>Kalan</dt><dd>{{ usd.format(pace.remaining) }}</dd></div>
                <div v-if="perDay !== null"><dt>Gereken günlük kâr</dt><dd>{{ usd.format(perDay) }}</dd></div>
                <div v-if="summary.forecastProfit !== null"><dt>Bu hızla ay sonu</dt><dd>{{ usd.format(summary.forecastProfit) }}</dd></div>
              </dl>
              <small v-if="summary.month.coverage !== null && summary.month.coverage < 0.995" class="dip">Kâr, gelirin {{ pct.format(summary.month.coverage) }} kadarı için hesaplanabildi; alış fiyatı bilinmeyen satışlar hedefe sayılmıyor.</small>
              <bl-button v-if="canEdit" class="sola" size="small" variant="tertiary" kind="neutral" icon="edit" @bl-click="startEdit">Hedefi değiştir</bl-button>
            </template>
            <template v-else>
              <p class="bos">Aylık kâr hedefi belirlenmedi.<template v-if="summary.forecastProfit !== null">{{ " " }}Bu hızla ay sonu tahmini {{ usd.format(summary.forecastProfit) }}.</template></p>
              <bl-button v-if="canEdit" class="sola" size="small" variant="secondary" icon="plus" @bl-click="startEdit">Hedef belirle</bl-button>
            </template>
          </div>
        </section>

        <section class="kart" aria-labelledby="y-gunluk">
          <header class="kart-bas"><h3 id="y-gunluk">Günlük ciro</h3><span>{{ monthName }} · en yüksek gün {{ tl.format(peak > 1 ? peak : 0) }}</span></header>
          <div class="kart-ic">
            <div class="cubuklar" role="img" :aria-label="`${monthName} ayı günlük ciro grafiği`">
              <div v-for="point in summary.daily" :key="point.day" class="gun" :class="{ bugun: point.day === todayIndex, gelecek: point.day > todayIndex }"
                :title="`${point.day} ${monthName}: ${tl.format(point.revenue)}`">
                <div class="sutun" :style="{ height: Math.max(point.revenue > 0 ? 3 : 0, point.revenue / peak * 100) + '%' }"></div>
                <span v-if="point.day === 1 || point.day % 5 === 0 || point.day === todayIndex">{{ point.day }}</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div class="iki">
        <section class="kart" aria-labelledby="y-urun">
          <header class="kart-bas"><h3 id="y-urun">En çok satan ürünler</h3><span>Son 30 gün · KDV'siz gelire göre</span></header>
          <p v-if="!summary.topProducts.length" class="bos pad">Son 30 günde satış sayılan sipariş yok.</p>
          <table v-else class="liste">
            <thead><tr><th>Ürün</th><th class="sag">Adet</th><th class="sag">Gelir</th><th class="sag">Tahmini kâr (USD)</th></tr></thead>
            <tbody>
              <tr v-for="row in summary.topProducts" :key="row.key">
                <td><span class="ad" :title="row.name">{{ row.name }}</span><div class="iz"><div :style="{ width: row.net / maxProduct * 100 + '%' }"></div></div></td>
                <td class="sag">{{ count.format(row.qty) }}</td>
                <td class="sag">{{ tl.format(row.net) }}</td>
                <td class="sag" :class="{ negative: row.profit !== null && row.profit < 0 }">{{ row.profit === null || !costsReady ? "—" : usd.format(row.profit) }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="kart" aria-labelledby="y-kategori">
          <header class="kart-bas"><h3 id="y-kategori">Kategoriler</h3><span>Son 30 gün</span></header>
          <p v-if="!summary.topCategories.length" class="bos pad">{{ costsReady ? "Satılan ürünler katalogdaki bir kategoriyle eşleşmedi." : "Kategori için katalog okunamadı." }}</p>
          <table v-else class="liste">
            <thead><tr><th>Kategori</th><th class="sag">Adet</th><th class="sag">Gelir</th></tr></thead>
            <tbody>
              <tr v-for="row in summary.topCategories" :key="row.key">
                <td><span class="ad" :title="row.name">{{ row.name }}</span><div class="iz"><div :style="{ width: row.net / maxCategory * 100 + '%' }"></div></div></td>
                <td class="sag">{{ count.format(row.qty) }}</td>
                <td class="sag">{{ tl.format(row.net) }}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>

      <div class="uc">
        <section class="kart" aria-labelledby="y-teklif">
          <header class="kart-bas"><h3 id="y-teklif">Teklif hattı</h3><bl-button size="small" variant="tertiary" kind="neutral" @bl-click="emit('open', 'quotes')">Teklifler</bl-button></header>
          <div class="kart-ic">
            <p v-if="!pipeline" class="bos">Teklifler okunamadı.</p>
            <dl v-else class="satirlar">
              <div><dt>Yanıt bekleyen teklif (son 90 gün)</dt><dd>{{ pipeline.waiting }}</dd></div>
              <div v-for="[currency, total] in pipeline.waitingTotals" :key="currency"><dt>Bekleyen tutar ({{ currency }})</dt><dd>{{ money(total, currency) }}</dd></div>
              <div><dt>7 gün içinde süresi dolacak</dt><dd :class="{ negative: pipeline.expiringSoon > 0 }">{{ pipeline.expiringSoon }}</dd></div>
              <div><dt>Son 90 günde siparişe dönen</dt><dd>{{ pipeline.converted90 }} / {{ pipeline.sent90 }}<template v-if="conversion !== null"> · {{ pct.format(conversion) }}</template></dd></div>
              <div><dt>Tekliften siparişe ortalama</dt><dd>{{ pipeline.averageDays === null ? "—" : `${count.format(pipeline.averageDays)} gün` }}</dd></div>
            </dl>
          </div>
        </section>

        <section class="kart" aria-labelledby="y-terk">
          <header class="kart-bas"><h3 id="y-terk">Terk edilen sepetler</h3><bl-button size="small" variant="tertiary" kind="neutral" @bl-click="emit('open', 'sales')">Siparişler</bl-button></header>
          <div class="kart-ic">
            <dl class="satirlar">
              <div><dt>İlgilenilmeyi bekleyen</dt><dd>{{ abandoned.open }}</dd></div>
              <div><dt>Sepet tutarı</dt><dd>{{ tl.format(abandoned.amount) }}</dd></div>
              <div><dt>Telefonu ya da e-postası olan</dt><dd>{{ abandoned.reachable }}</dd></div>
            </dl>
            <small class="dip">Son 14 günün kayıtları.</small>
          </div>
        </section>

        <section class="kart" aria-labelledby="y-onay">
          <header class="kart-bas"><h3 id="y-onay">Onay bekleyen siparişler</h3><bl-button size="small" variant="tertiary" kind="neutral" @bl-click="emit('open', 'sales')">Siparişler</bl-button></header>
          <div class="kart-ic">
            <dl class="satirlar">
              <div><dt>{{ monthName }} ayında</dt><dd>{{ summary.pending.count }}</dd></div>
              <div><dt>Tutar</dt><dd>{{ tl.format(summary.pending.amount) }}</dd></div>
              <div><dt>Geçen ay toplam ciro</dt><dd>{{ tl.format(summary.previousMonth.revenue) }}</dd></div>
            </dl>
            <small class="dip">Onay bekleyenler ciroya ve kâra girmez.</small>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.yonetim { flex: 1; min-height: 0; min-width: 0; overflow: auto; container: yonetim / inline-size; }
.yonetim-duzen { max-width: 1450px; margin-inline: auto; padding: 24px clamp(16px, 2.4cqi, 32px) 32px; display: grid; gap: 16px; }
.baslik { display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px 20px; }
.baslik h2 { margin: 0; font-size: var(--bl-font-size-2xl); letter-spacing: -0.024em; line-height: 1.2; font-weight: var(--bl-font-weight-semibold); }
.ust-bilgi { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; margin-top: 8px; font-size: var(--bl-font-size-s); color: var(--c-mid); }
.ust-bilgi span { display: inline-flex; align-items: center; gap: 4px; }
.kart { min-width: 0; border: 1px solid var(--c-border); border-radius: var(--bl-border-radius-l); background: var(--c-card); }
.kart-bas { display: flex; justify-content: space-between; align-items: center; gap: 8px 16px; flex-wrap: wrap; min-height: 48px; padding: 8px 16px; border-bottom: 1px solid var(--c-border-soft); }
.kart-bas h3 { margin: 0; font-size: var(--bl-font-size-m); font-weight: var(--bl-font-weight-semibold); }
.kart-bas > span { font-size: var(--bl-font-size-s); color: var(--c-mid); }
.kart-ic { display: grid; gap: 12px; padding: 12px 16px 16px; }
.kart-not { margin: 0; padding: 8px 16px; border-top: 1px solid var(--c-border-soft); font-size: var(--bl-font-size-s); line-height: 1.45; color: var(--c-mid); }
.olcu-izgara { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.olcu { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 0; padding: 12px 16px; border-right: 1px solid var(--c-border-soft); }
.olcu:last-child { border-right: 0; }
.olcu-ad { display: flex; align-items: center; gap: 8px; color: var(--c-mid); font-size: var(--bl-font-size-s); }
.olcu-ad :is(svg, bl-icon) { flex: none; color: var(--badge-bekliyor-c); }
.olcu > strong { font-size: clamp(18px, 2.2cqi, 28px); line-height: 1.22; letter-spacing: -0.022em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.olcu-not { font-size: var(--bl-font-size-s); line-height: 1.45; color: var(--c-mid); }
.positive { color: var(--green); }
.negative { color: var(--red); }
.iki { display: grid; grid-template-columns: minmax(280px, 1fr) minmax(0, 2fr); align-items: start; gap: 16px; }
.iki:nth-of-type(2) { grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr); }
.uc { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: start; gap: 16px; }
.bos { margin: 0; color: var(--c-mid); font-size: var(--bl-font-size-s); line-height: 1.5; }
.bos.pad { padding: 16px; }
.sola { justify-self: start; }
.hedef-sayi { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.hedef-sayi strong { font-size: var(--bl-font-size-2xl); font-weight: var(--bl-font-weight-semibold); font-variant-numeric: tabular-nums; }
.hedef-sayi span { color: var(--c-mid); font-size: var(--bl-font-size-s); font-variant-numeric: tabular-nums; }
.hedef-cubuk { position: relative; height: 8px; border-radius: 4px; background: var(--c-track); }
.hedef-cubuk .dolu { height: 100%; border-radius: 4px; background: var(--accent); }
.hedef-cubuk .beklenen { position: absolute; top: -4px; bottom: -4px; width: 2px; margin-left: -1px; background: var(--c-text); }
.bas-sag { display: inline-flex; align-items: center; gap: 4px; }
.bilgi { display: grid; gap: 6px; padding: 12px; border-radius: var(--bl-border-radius-m); background: var(--c-panel); font-size: var(--bl-font-size-s); line-height: 1.5; }
.bilgi p { margin: 0; }
.bilgi .soluk { color: var(--c-mid); }
.hedef-form { display: grid; gap: 8px; }
.hedef-form small, .dip { color: var(--c-mid); font-size: var(--bl-font-size-s); }
.hedef-dugme { display: flex; gap: 8px; }
.satirlar { margin: 0; }
.satirlar > div { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--c-border-soft); font-size: var(--bl-font-size-s); }
.satirlar > div:last-child { border-bottom: 0; }
.satirlar dt { color: var(--c-mid); }
.satirlar dd { margin: 0; font-weight: var(--bl-font-weight-semibold); font-variant-numeric: tabular-nums; text-align: right; }
.cubuklar { display: flex; align-items: flex-end; gap: 3px; height: 168px; padding-bottom: 18px; }
.gun { position: relative; flex: 1 1 0; min-width: 0; height: 100%; display: flex; align-items: flex-end; }
.gun .sutun { width: 100%; border-radius: 3px 3px 0 0; background: color-mix(in srgb, var(--accent) 55%, var(--c-card)); }
.gun:hover .sutun { background: var(--accent); }
.gun.bugun .sutun { background: var(--accent); }
.gun.gelecek { border-bottom: 1px dashed var(--c-border); }
.gun:not(.gelecek) { border-bottom: 1px solid var(--c-border); }
.gun span { position: absolute; top: 100%; left: 50%; translate: -50% 4px; font-size: 11px; color: var(--c-mid); font-variant-numeric: tabular-nums; }
.gun.bugun span { color: var(--c-text); font-weight: var(--bl-font-weight-semibold); }
.liste { width: 100%; border-collapse: collapse; font-size: var(--bl-font-size-s); }
.liste th { padding: 8px 16px; text-align: left; font-weight: var(--bl-font-weight-medium); color: var(--c-mid); border-bottom: 1px solid var(--c-border-soft); white-space: nowrap; }
.liste td { padding: 8px 16px; border-bottom: 1px solid var(--c-border-soft); vertical-align: top; font-variant-numeric: tabular-nums; }
.liste tr:last-child td { border-bottom: 0; }
.liste td:first-child { width: 100%; max-width: 0; }
.liste .sag { text-align: right; white-space: nowrap; }
.liste .ad { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.iz { height: 3px; margin-top: 6px; border-radius: 2px; background: var(--c-track); }
.iz > div { height: 100%; border-radius: 2px; background: color-mix(in srgb, var(--accent) 55%, var(--c-card)); }
@container yonetim (max-width: 900px) {
  .iki, .iki:nth-of-type(2), .uc { grid-template-columns: minmax(0, 1fr); }
  .olcu-izgara { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .olcu:nth-child(even) { border-right: 0; }
  .olcu:nth-child(n+3) { border-top: 1px solid var(--c-border-soft); }
}
</style>
