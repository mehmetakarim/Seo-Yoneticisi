<script setup lang="ts">
/**
 * Teklif listesi (Faz T).
 *
 * Varsayılan sıra teklifin son işlemine göredir; kullanıcı kayıt tarihine göre de sıralayabilir.
 * Durum süzgeci aynı sıraya uygulanır.
 *
 * Kroma (`.list-panel`, `.search`, `.filters`) `styles.css`ten.
 */
import { computed, onMounted, ref, watch } from "vue";
import { useStore } from "../../store";
import { teamClient, teamSession, teamUser, teamWorkspace } from "../../teamConnection";
import { teamQuoteCanEdit, teamQuoteOwners, teamQuoteQueue, teamQuoteSaving, teamQuotesOffline } from "../../teamQuotes";
import { matchesOwner, openByOwner, ownerName, OWNER_ALL, OWNER_ME, OWNER_NONE } from "../../quoteOwners";
import Icon from "../Icon.vue";
import ListPanel, { type ListSort } from "../ListPanel.vue";
import type { Quote } from "../../types";
import QuoteOwnerBulkDialog from "./QuoteOwnerBulkDialog.vue";

type QuoteRow = Quote;

const store = useStore();
const panel = ref<{ focusSearch: () => void } | null>(null);
defineExpose({ focusSearch: () => panel.value?.focusSearch() });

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

/** Sahip süzgeci yalnızca ekip kipinde ve sunucuda sahip alanı varken çizilir. */
const owners = computed(() => (teamUser.value ? teamQuoteOwners.value : null));
const ownerFilter = ref(OWNER_ALL);
watch(owners, (list) => {
  const value = ownerFilter.value;
  if (!list || (![OWNER_ALL, OWNER_ME, OWNER_NONE].includes(value) && !list.some((owner) => owner.id === value))) {
    ownerFilter.value = OWNER_ALL;
  }
});
const sahipSuzuldu = computed(() => !!owners.value && ownerFilter.value !== OWNER_ALL);
const ownedQuotes = computed(() => owners.value && ownerFilter.value !== OWNER_ALL
  ? store.quotes.filter((quote) => matchesOwner(quote, ownerFilter.value, teamUser.value))
  : store.quotes);
/** Kimin elinde kaç açık teklif var; süzgeçten bağımsız, tek kişilik ekipte gürültü. */
const acikSahipler = computed(() => {
  const rows = owners.value && owners.value.length > 1 ? openByOwner(store.quotes, owners.value) : [];
  return rows.length > 1 || rows.some((row) => row.id !== null) ? rows : [];
});

// Toplu atama: hangi teklifler atanacağını o an listelenenler belirler.
const bulkOpen = ref(false);
const bulkBusy = ref(false);
const bulkDone = ref(0);
const bulkIds = ref<string[]>([]);
const canBulk = computed(() => !!owners.value && teamQuoteCanEdit.value && !teamQuotesOffline.value);
function openBulk() {
  bulkIds.value = visibleQuotes.value.flatMap((quote) => (typeof quote.id === "string" ? [quote.id] : []));
  bulkDone.value = 0;
  bulkOpen.value = bulkIds.value.length > 0;
}
async function confirmBulk(owner: string | null) {
  if (bulkBusy.value) return;
  bulkBusy.value = true;
  try {
    await store.setQuotesOwner(bulkIds.value, owner, (done) => { bulkDone.value = done; });
  } finally {
    bulkBusy.value = false;
    bulkOpen.value = false;
  }
}

const acikTeklifler = computed(() => ownedQuotes.value.filter((quote) => quote.status === "sent"));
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

const sorts: ListSort<QuoteRow>[] = [
  { key: "activity", label: "Son işlem" },
  { key: "newest", label: "Tarih: yeni → eski", compare: (a, b) => byDate(b.created_at, a.created_at) },
  { key: "oldest", label: "Tarih: eski → yeni", compare: (a, b) => byDate(a.created_at, b.created_at) },
  { key: "total", label: "Tutar: yüksek → düşük", compare: (a, b) => b.grand_total - a.grand_total },
];
/** ISO tarihleri metin olarak sıralanır; tarihi olmayan kayıt sona düşer. */
function byDate(a: string | null | undefined, b: string | null | undefined) {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  return a.localeCompare(b);
}
// Teklif sayısı binleri buldu: numara ya da müşteri adıyla aranabilmeli.
const search = ref("");
const visibleQuotes = computed(() => {
  const terms = search.value.toLocaleLowerCase("tr").trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return ownedQuotes.value;
  return ownedQuotes.value.filter((quote) => {
    const text = `${quote.no} ${quote.contact_name ?? ""}`.toLocaleLowerCase("tr");
    return terms.every((term) => text.includes(term));
  });
});
const dayFormat = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" });
function createdDate(value: string | null | undefined) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? dayFormat.format(date) : "";
}

function deletionDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateFormat.format(date) : "";
}
</script>

<template>
  <ListPanel
    ref="panel"
    v-model:filter="statusFilter"
    v-model:search="search"
    :search-placeholder="trashOpen ? '' : 'Teklif no veya müşteri ara'"
    :sorts="trashOpen ? [] : sorts"
    sort-id="quotes"
    :noun="trashOpen ? '' : 'teklif'"
    :items="trashOpen ? [] : visibleQuotes"
    :item-key="(q) => q.id"
    :selected-key="store.quote?.id"
    :filters="trashOpen ? [] : DURUMLAR"
    @select="(q) => store.openQuote(q.id)"
  >
    <template #toolbar>
      <div v-if="trashOpen" class="baslik"><b>Silinenler</b></div>
      <bl-button v-if="teamUser && teamQuoteCanEdit" variant="secondary" kind="neutral" size="small"
        :icon="trashOpen ? 'edit' : 'archive'" :disabled="store.quoteLifecycleBusy || teamQuoteSaving"
        @bl-click="store.setQuoteTrashOpen(!trashOpen)">
        {{ trashOpen ? "Tekliflere dön" : "Silinenler" }}
      </bl-button>
      <bl-button v-if="!trashOpen" icon="plus" title="Yeni teklif" label="Yeni teklif"
        :disabled="!!teamUser && (!teamQuoteCanEdit || teamQuoteSaving || store.quoteLifecycleBusy)"
        @bl-click="store.createQuote()" />
    </template>

    <template v-if="!trashOpen && owners" #selects>
      <bl-select class="sahip-suzgec" label="Sahip" label-fixed size="small" :value="ownerFilter"
        @bl-select="ownerFilter = $event.detail?.value ?? OWNER_ALL">
        <bl-select-option :value="OWNER_ALL">Herkes</bl-select-option>
        <bl-select-option :value="OWNER_ME">Bende</bl-select-option>
        <bl-select-option v-for="owner in owners.filter((o) => o.id !== teamUser)" :key="owner.id" :value="owner.id">{{ owner.name }}</bl-select-option>
        <bl-select-option :value="OWNER_NONE">Sahipsiz</bl-select-option>
      </bl-select>
      <bl-button v-if="canBulk" class="toplu-ata" variant="secondary" kind="neutral" size="small" aria-haspopup="dialog"
        :disabled="!visibleQuotes.length || teamQuoteSaving || store.quoteLifecycleBusy"
        title="Şu an listelenen tekliflerin hepsini bir kişiye yazar" @bl-click="openBulk">Listelenenleri ata</bl-button>
    </template>

    <template v-if="!trashOpen && acikTeklifler.length" #info>
      <span>{{ acikTeklifler.length }} açık · {{ acikToplamlar }}</span>
    </template>

    <template #summary>
      <div v-if="teamUser && (teamQuotesOffline || teamQuoteQueue.pending || teamQuoteQueue.conflicts)" class="ozet" role="status">
        <bl-badge v-if="teamQuotesOffline" size="small" class="tone-tamamlandi">Çevrimdışı · Bu cihazdaki son kayıtlar</bl-badge>
        <bl-badge v-if="teamQuoteQueue.pending" size="small" class="tone-bekliyor">{{ teamQuoteQueue.pending }} işlem eşitlenmeyi bekliyor</bl-badge>
        <bl-badge v-if="teamQuoteQueue.conflicts" size="small" class="tone-eksik">{{ teamQuoteQueue.conflicts }} işlem eşitlenemedi</bl-badge>
      </div>
      <div v-if="!trashOpen && acikSahipler.length" class="ozet" aria-label="Kişi bazında açık teklifler">
        <span v-for="row in acikSahipler" :key="row.id ?? 'none'" class="lp-sub">
          {{ row.name }} <b>{{ row.count }} açık</b>
          <template v-for="[c, v] in row.totals" :key="c"> · {{ para(v, c) }}</template>
        </span>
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
        <time v-if="createdDate(q.created_at)" :datetime="q.created_at" title="Teklifin kayıt tarihi">{{ createdDate(q.created_at) }}</time>
        <template v-if="createdDate(q.created_at)"> · </template>{{ q.contact_name || "kişi seçilmedi" }} · {{ q.items.length }} kalem
        <template v-if="q.version_count"> · v{{ q.version_count + (q.status === 'draft' ? 1 : 0) }}</template>
        <template v-if="owners && q.owner_id"> · {{ ownerName(q.owner_id, owners) }}</template>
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

    <template #footer>
      <QuoteOwnerBulkDialog v-if="bulkOpen && owners" :count="bulkIds.length" :owners="owners" :busy="bulkBusy"
        :done="bulkDone" @close="bulkOpen = false" @confirm="confirmBulk" />
    </template>

    <template #empty>
      <template v-if="!store.quotesBusy">
        <Icon name="fileEdit" :size="30" style="margin-bottom: 10px" />
        <div>{{ sahipSuzuldu ? "Bu sahipte teklif yok" : store.quoteStatusFilter ? "Bu durumda teklif yok" : "Henüz teklif yok" }}</div>
        <p v-if="sahipSuzuldu" class="e-alt">
          Bir teklifi açıp <b>Sahip</b> alanından atayabilirsiniz. Yeni açtığınız teklifler
          doğrudan size yazılır.
        </p>
        <p v-else-if="!store.quoteStatusFilter" class="e-alt">
          <b>+</b> ile teklif açın, satırları kataloğunuzdan ekleyin. Fiyat ve KDV ürünün
          kendi verisinden geliyor.
        </p>
      </template>
    </template>
  </ListPanel>
</template>

<style scoped>
.sahip-suzgec { min-width: 0; }
.toplu-ata { align-self: end; justify-self: start; }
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
