<script setup lang="ts">
/**
 * Teklif listesi (Faz T).
 *
 * Sıralama teklifin son işlemine göre yapılır. Durum süzgeci aynı sıraya uygulanır.
 *
 * Kroma (`.list-panel`, `.search`, `.filters`) `styles.css`ten.
 */
import { computed, onMounted, watch } from "vue";
import { useStore } from "../../store";
import { teamClient, teamSession, teamUser, teamWorkspace } from "../../teamConnection";
import { teamQuoteCanEdit, teamQuoteQueue, teamQuoteSaving, teamQuotesOffline } from "../../teamQuotes";
import Icon from "../Icon.vue";
import ListPanel from "../ListPanel.vue";

const store = useStore();
// Teklif listesinde arama kutusu yok (sayı az). ⌘F sözleşmesi boş geçiliyor.
defineExpose({ focusSearch: () => {} });

onMounted(() => void store.loadQuotes());
watch([teamClient, teamSession, teamWorkspace], ([client, session, workspace], _, onCleanup) => {
  if (!client || !session || !workspace) return;
  const channel = client.channel(`quotes:${workspace}`).on("postgres_changes", {
    event: "*", schema: "public", table: "team_quotes", filter: `workspace_id=eq.${workspace}`,
  }, () => { void store.loadQuotes(); }).subscribe();
  const trashChannel = client.channel(`quotes-trash:${workspace}`).on("postgres_changes", {
    event: "*", schema: "public", table: "team_quote_trash_state", filter: `workspace_id=eq.${workspace}`,
  }, ({ new: state }) => { void store.observeQuoteTrash(state); }).subscribe();
  onCleanup(() => {
    void client.removeChannel(channel);
    void client.removeChannel(trashChannel);
  });
}, { immediate: true });

const DURUMLAR = [
  { key: "", label: "Tümü" },
  { key: "draft", label: "Taslak" },
  { key: "sent", label: "Gönderildi" },
  { key: "won", label: "Kazanıldı" },
  { key: "lost", label: "Kaybedildi" },
];

/** Rozet tonu — mevcut durum token'ları, yeni renk icat edilmiyor. */
const TON: Record<string, string> = {
  draft: "bekliyor",
  sent: "uygun",
  won: "tamamlandi",
  lost: "eksik",
  expired: "hatali",
};

const bugun = new Date().toISOString().slice(0, 10);
/** Gönderilmiş ve süresi geçmiş teklif — kapanmayı bekliyor. */
const suresiGecti = (q: { status: string; valid_until: string | null }) =>
  q.status === "sent" && !!q.valid_until && q.valid_until.slice(0, 10) < bugun;

const para = (v: number, c: string) =>
  new Intl.NumberFormat("tr-TR", { style: "currency", currency: c, maximumFractionDigits: 0 })
    .format(v === 0 ? 0 : v);

const acikTeklifler = computed(() => store.quotes.filter((quote) => quote.status === "sent"));
const acikToplamlar = computed(() => {
  const totals = new Map<string, number>();
  for (const quote of acikTeklifler.value) {
    totals.set(quote.currency, (totals.get(quote.currency) ?? 0) + quote.grand_total);
  }
  return [...totals].map(([currency, total]) => para(total, currency)).join(" · ");
});
const ozet = computed(() => store.quoteSummary);
const trashOpen = computed(() => !!teamUser.value && teamQuoteCanEdit.value && store.quoteTrashOpen);
const trashBusy = computed(() => store.quoteLifecycleBusy || teamQuotesOffline.value || teamQuoteSaving.value);
const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });
const statusFilter = computed({
  get: () => store.quoteStatusFilter,
  set: (value: string) => {
    store.quoteStatusFilter = value;
    void store.loadQuotes();
  },
});

function deletionDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateFormat.format(date) : "";
}
</script>

<template>
  <ListPanel
    v-model:filter="statusFilter"
    :items="trashOpen ? [] : store.quotes"
    :item-key="(q) => q.id"
    :selected-key="store.quote?.id"
    :filters="trashOpen ? [] : DURUMLAR"
    @select="(q) => store.openQuote(q.id)"
  >
    <template #toolbar>
      <div class="baslik">
        <b>{{ trashOpen ? "Silinenler" : `${store.quotes.length} teklif` }}</b>
        <span v-if="!trashOpen && acikTeklifler.length" class="lp-sub">
          {{ acikTeklifler.length }} açık · {{ acikToplamlar }}
        </span>
      </div>
      <bl-button v-if="teamUser && teamQuoteCanEdit" variant="secondary" kind="neutral" size="small"
        :icon="trashOpen ? 'edit' : 'archive'" :disabled="store.quoteLifecycleBusy || teamQuoteSaving"
        @bl-click="store.setQuoteTrashOpen(!trashOpen)">
        {{ trashOpen ? "Tekliflere dön" : "Silinenler" }}
      </bl-button>
      <bl-button v-if="!trashOpen" icon="plus" title="Yeni teklif" label="Yeni teklif"
        :disabled="!!teamUser && (!teamQuoteCanEdit || teamQuoteSaving || store.quoteLifecycleBusy)"
        @bl-click="store.createQuote()" />
    </template>

    <template #summary>
      <div v-if="teamUser && (teamQuotesOffline || teamQuoteQueue.pending || teamQuoteQueue.conflicts)" class="ozet" role="status">
        <bl-badge v-if="teamQuotesOffline" size="small" class="tone-tamamlandi">Çevrimdışı · Bu cihazdaki son kayıtlar</bl-badge>
        <bl-badge v-if="teamQuoteQueue.pending" size="small" class="tone-bekliyor">{{ teamQuoteQueue.pending }} işlem eşitlenmeyi bekliyor</bl-badge>
        <bl-badge v-if="teamQuoteQueue.conflicts" size="small" class="tone-eksik">{{ teamQuoteQueue.conflicts }} işlem eşitlenemedi</bl-badge>
      </div>
      <!-- Kazanma/kaybetme özeti: fazın bitiş şartı "kayıp nedeni raporlanabiliyor".
           Hiç kapanmış teklif yokken çizilmiyor — boş rapor gürültüdür. -->
      <div v-if="!trashOpen && ozet && (ozet.won_count || ozet.lost_count)" class="ozet">
        <bl-badge size="small" class="tone-uygun">{{ ozet.won_count }} kazanıldı</bl-badge>
        <span v-for="[c, v] in ozet.won_totals" :key="c" class="lp-sub">{{ para(v, c) }}</span>
        <bl-badge size="small" class="tone-eksik">{{ ozet.lost_count }} kaybedildi</bl-badge>
        <span v-for="[neden, n] in ozet.lost_reasons.slice(0, 4)" :key="neden" class="lp-sub">{{ neden }} <b>{{ n }}</b></span>
      </div>
    </template>

    <template v-if="trashOpen" #body>
      <p v-if="store.quotesBusy" class="trash-state" role="status">
        <bl-spinner size="var(--bl-size-m)" /> {{ store.quoteTrash.length ? "Silinen teklifler güncelleniyor…" : "Silinen teklifler yükleniyor…" }}
      </p>
      <bl-alert v-if="store.quoteTrashError" variant="danger" :description="store.quoteTrashError" role="alert">
        <bl-button slot="action" :disabled="trashBusy" @bl-click="store.loadQuotes()">Tekrar dene</bl-button>
      </bl-alert>
      <bl-table v-if="store.quoteTrash.length" class="dense" aria-label="Silinen teklifler">
        <bl-table-body>
          <bl-table-row v-for="quote in store.quoteTrash" :key="quote.id">
            <bl-table-cell>
              <div>
                <div class="lp-name" :title="quote.no">{{ quote.no }}</div>
                <time class="lp-sub" :datetime="quote.deleted_at">{{ deletionDate(quote.deleted_at) }}</time>
              </div>
            </bl-table-cell>
            <bl-table-cell>
              <span class="cell-end">
                <bl-button variant="secondary" kind="neutral" size="small" :label="`${quote.no} teklifini geri yükle`"
                  :disabled="trashBusy" @bl-click="store.restoreQuote(quote.id)">Geri yükle</bl-button>
              </span>
            </bl-table-cell>
          </bl-table-row>
        </bl-table-body>
      </bl-table>
      <div v-else-if="!store.quotesBusy && !store.quoteTrashError" class="empty">Silinmiş teklif yok.</div>
    </template>

    <template #row="{ item: q }">
      <div class="lp-name">{{ q.no }}</div>
      <div class="lp-sub">
        {{ q.contact_name || "kişi seçilmedi" }} · {{ q.items.length }} kalem
        <template v-if="q.version_count"> · v{{ q.version_count + (q.status === 'draft' ? 1 : 0) }}</template>
      </div>
      <div class="lp-badges">
        <bl-badge size="small" :class="`tone-${TON[q.status] ?? 'bekliyor'}`">{{ q.status_label }}</bl-badge>
        <!-- Süresi geçmiş açık teklif: kapatılmayı bekleyen bir iş. -->
        <bl-badge v-if="suresiGecti(q)" size="small" class="tone-eksik">süresi geçti</bl-badge>
      </div>
    </template>

    <template #meta="{ item: q }">
      <span class="lp-stack">
        <span class="lp-name">{{ para(q.grand_total, q.currency) }}</span>
        <!-- 🔴 Marj yalnızca burada; müşteriye giden çıktıda yok. -->
        <span v-if="q.margin" class="t-marj" :class="q.margin.state">%{{ q.margin.pct.toFixed(0) }}</span>
      </span>
    </template>

    <template #empty>
      <template v-if="!store.quotesBusy">
        <Icon name="fileEdit" :size="30" style="margin-bottom: 10px" />
        <div>{{ store.quoteStatusFilter ? "Bu durumda teklif yok" : "Henüz teklif yok" }}</div>
        <p v-if="!store.quoteStatusFilter" class="e-alt">
          <b>+</b> ile teklif açın, satırları kataloğunuzdan ekleyin. Fiyat ve KDV ürünün
          kendi verisinden geliyor.
        </p>
      </template>
    </template>
  </ListPanel>
</template>

<style scoped>
.baslik { flex: 1; min-width: 0; display: flex; flex-direction: column; font: var(--bl-font-title-3-medium); }
.ozet {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bl-size-3xs) var(--bl-size-2xs);
  padding: 0 var(--bl-size-xs) var(--bl-size-2xs);
}
.trash-state { display: flex; align-items: center; gap: var(--bl-size-2xs); margin: 0 0 var(--bl-size-2xs); font: var(--bl-font-body-text-3); }
.t-marj { font: var(--bl-font-body-text-3); font-variant-numeric: tabular-nums; color: var(--bl-color-neutral-dark); }
.t-marj.low { color: var(--warn-text); }
.t-marj.negative { color: var(--red); }
.e-alt { margin: 8px 0 0; font: var(--bl-font-body-text-3); line-height: 1.5; }
</style>
