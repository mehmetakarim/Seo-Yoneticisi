<script setup lang="ts">
import { computed, inject, nextTick, ref, shallowRef, watch } from "vue";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useStore } from "../store";
import { computeBadge } from "../validation";
import Icon from "./Icon.vue";
import MetaSeoCard from "./MetaSeoCard.vue";
import DetailsSeoCard from "./DetailsSeoCard.vue";
import SeoResearchPanel from "./SeoResearchPanel.vue";
import ImageScoreCard from "./ImageScoreCard.vue";
import TechTableCard from "./TechTableCard.vue";
import SchemaCard from "./SchemaCard.vue";
import FeedChangeNotice from "./FeedChangeNotice.vue";
import OutcomeTimeline from "./OutcomeTimeline.vue";
import QueryComparisonModal from "./QueryComparisonModal.vue";
import ProductContacts from "./contacts/ProductContacts.vue";
import IdeasoftPushModal from "./IdeasoftPushModal.vue";
import ProductSeoConflictModal from "./ProductSeoConflictModal.vue";
import type { ProductDetail } from "../types";
import { teamChatProductShareKey, type ChatProductRecipient } from "../teamChatProductShare";
import {
  productSeoHasConflict, teamProductSeoConflictHistory, teamProductSeoScope, teamSeoSync,
  type TeamProductSeoConflictArchive, type TeamSeoRecord,
} from "../teamProductSeo";

const store = useStore();
const detail = computed(() => store.detail);
const sharedWithoutDraft = computed(() => Boolean(detail.value?.team_seo_scope && detail.value.seo_revision == null));
const hasMetaDraft = computed(() => Boolean(detail.value?.local_meta_draft) || !sharedWithoutDraft.value);
const hasDetailsDraft = computed(() => Boolean(detail.value?.local_details_draft) || !sharedWithoutDraft.value);
const metaDone = computed(() => !sharedWithoutDraft.value && !detail.value?.local_meta_draft && detail.value?.meta_status === "done");
const sharedSku = computed(() => detail.value?.sku === store.selectedSku && detail.value?.team_seo_scope === teamProductSeoScope()
  ? detail.value.sku : null);
const chatProductShare = inject(teamChatProductShareKey, null);
const shareRecipient = computed(() => chatProductShare?.recipient.value ?? null);
const sharingProduct = ref(false);
const hasSeoConflict = computed(() => Boolean(sharedSku.value && productSeoHasConflict(sharedSku.value)));
const productActionsLocked = computed(() => hasSeoConflict.value || store.generating || store.generatingDetails ||
  store.techStructuring || store.techTableSaving || store.productDraftBusy || store.ideasoftBusy || !!store.ideasoftPreview);
const showResearch = ref(false);
const showComparison = ref(false);
const comparisonButton = ref<HTMLButtonElement | null>(null);
const conflictButton = ref<HTMLButtonElement | null>(null);
const historyButton = ref<HTMLButtonElement | null>(null);
const conflictModal = shallowRef<{ mode: "review" | "history"; product: ProductDetail } | null>(null);
const conflictHistory = shallowRef<TeamProductSeoConflictArchive[]>([]);
const techTable = ref<InstanceType<typeof TechTableCard> | null>(null);
const detailPane = ref<HTMLElement | null>(null);
let historyRequest = 0;

watch(() => store.selectedSku, () => { showComparison.value = false; });
watch([sharedSku, teamProductSeoScope], () => {
  conflictModal.value = null;
  conflictHistory.value = [];
  void refreshConflictHistory();
}, { immediate: true });

async function refreshConflictHistory() {
  const request = ++historyRequest;
  const sku = sharedSku.value;
  if (!sku) return;
  try {
    const entries = await teamProductSeoConflictHistory(sku);
    if (request === historyRequest) conflictHistory.value = entries;
  } catch {
    if (request === historyRequest) conflictHistory.value = [];
  }
}

function openConflictModal(mode: "review" | "history") {
  if (detail.value && sharedSku.value === detail.value.sku) conflictModal.value = { mode, product: detail.value };
}

async function closeConflictModal() {
  const mode = conflictModal.value?.mode;
  conflictModal.value = null;
  await nextTick();
  const action = mode === "history" ? historyButton.value : conflictButton.value ?? historyButton.value;
  action?.focus({ preventScroll: true });
}

async function captureSeoEdits() {
  const product = conflictModal.value?.product;
  if (!product || detail.value !== product || sharedSku.value !== product.sku) {
    throw new Error("Ürün değişti. Karşılaştırmayı yeniden açın.");
  }
  const [edits, source] = await Promise.all([
    store.captureProductSeoConflictEdits(product),
    techTable.value?.captureSeoConflictSource(product),
  ]);
  if (detail.value !== product || sharedSku.value !== product.sku) {
    throw new Error("Ürün değişti. Karşılaştırmayı yeniden açın.");
  }
  return source === undefined ? edits : { ...edits, tech_source_text: source };
}

async function adoptSeoVersion(remote: TeamSeoRecord) {
  const modal = conflictModal.value;
  if (!modal || modal.product.sku !== remote.sku) return;
  techTable.value?.clearSeoConflictSource(modal.product);
  const restored = await store.reloadProductAfterSeoConflict(modal.product, remote);
  if (conflictModal.value !== modal) return;
  await refreshConflictHistory();
  if (conflictModal.value !== modal) return;
  await closeConflictModal();
  store.toast(restored ? "Ortak SEO sürümü açıldı. Bu cihazdaki düzenlemeler saklandı."
    : "Düzenlemeler saklandı. Ortak SEO sürümünü görmek için ürünü yeniden açın.");
}

async function closeComparison() {
  showComparison.value = false;
  await nextTick();
  comparisonButton.value?.focus();
}

watch(
  () => detail.value?.sku,
  () => {
    if (detailPane.value) detailPane.value.scrollTop = 0;
  },
  { flush: "post" },
);

// Düzenlenebilir yerel alanlar (taslak ?? feed değeri)
const title = ref("");
const desc = ref("");
const searchKw = ref("");
const keyword = ref("");

// Detay nesnesi tazelenince (seçim, senkron veya Gemini üretimi) yerel alanları güncelle.
// Not: taslak kaydı yalnızca listeyi yeniler, detail nesnesini değiştirmez → yazarken ezilmez.
watch(
  () => store.detail,
  (d) => {
    if (!d) return;
    const useDraft = !d.team_seo_scope || d.seo_revision != null || d.local_meta_draft;
    title.value = (useDraft ? d.draft_title : null) ?? d.title ?? "";
    desc.value = (useDraft ? d.draft_descriptions : null) ?? d.descriptions ?? "";
    searchKw.value = (useDraft ? d.draft_search_keywords : null) ?? d.search_keywords ?? "";
    keyword.value = useDraft ? d.target_keyword ?? "" : "";
  },
  { immediate: true },
);

watch(() => detail.value?.draft_title ?? detail.value?.title ?? "", (value, previous) => {
  if (title.value === previous) title.value = value;
});
watch(() => detail.value?.draft_descriptions ?? detail.value?.descriptions ?? "", (value, previous) => {
  if (desc.value === previous) desc.value = value;
});
watch(() => detail.value?.draft_search_keywords ?? detail.value?.search_keywords ?? "", (value, previous) => {
  if (searchKw.value === previous) searchKw.value = value;
});
watch(() => detail.value?.target_keyword ?? "", (value, previous) => {
  if (keyword.value.trim() === previous) keyword.value = value;
});
watch(
  () => hasMetaDraft.value ? detail.value?.target_keyword ?? "" : "",
  (next, previous) => {
    if (keyword.value.trim() === previous) keyword.value = next;
  },
);

const liveBadge = computed(() =>
  computeBadge(title.value, desc.value, keyword.value, metaDone.value),
);

function scheduleDraftSave() {
  const product = detail.value;
  if (product) store.scheduleProductMetaEdits(product, {
    draft_title: title.value, draft_descriptions: desc.value, draft_search_keywords: searchKw.value,
  });
}

function scheduleKeywordSave() {
  const product = detail.value;
  if (product) store.scheduleProductMetaEdits(product, { target_keyword: keyword.value.trim() });
}

function onTitle(v: string) { title.value = v; scheduleDraftSave(); }
function onDesc(v: string) { desc.value = v; scheduleDraftSave(); }
function onSearch(v: string) { searchKw.value = v; scheduleDraftSave(); }
function onKeyword(e: Event) {
  keyword.value = (e.target as HTMLInputElement).value;
  scheduleKeywordSave();
}

// Araştırma panelinden hedef kelime seçildi → alanı doldur + kaydet.
function onPickKeyword(kw: string) {
  if (productActionsLocked.value) return;
  keyword.value = kw;
  scheduleKeywordSave();
}

async function openProduct() {
  if (detail.value?.url) {
    try {
      await openUrl(detail.value.url);
    } catch {
      store.toast("Bağlantı açılamadı", "error");
    }
  }
}

async function shareSelectedProduct(target: ChatProductRecipient) {
  const product = detail.value;
  const scope = teamProductSeoScope();
  if (!chatProductShare || !product || sharedSku.value !== product.sku || !target.canSend || sharingProduct.value) return;
  sharingProduct.value = true;
  try {
    const sent = await chatProductShare.send(target, { sku: product.sku, name: product.name });
    if (scope !== teamProductSeoScope() || sent === null) return;
    store.toast(sent ? `Ürün kartı ${target.name} ile paylaşıldı.`
      : `${target.name} ile paylaşım doğrulanamadı. Tekrar deneyin.`, sent ? "ok" : "error");
  } finally {
    sharingProduct.value = false;
  }
}
</script>

<template>
  <section ref="detailPane" class="detail om-scroll">
    <div v-if="detail" class="inner">
      <header class="detail-header">
        <!-- ürün başlığı -->
        <div class="prod-head">
          <div style="min-width:0">
            <div class="title-row">
              <h1>{{ detail.name }}</h1>
              <a v-if="detail.url" class="ext" title="Ürün sayfasını aç" @click.prevent="openProduct">
                <Icon name="external" :size="14" />
              </a>
            </div>
            <div class="meta-line">
              <span class="brand">{{ detail.brand || "—" }}</span>
              <span class="sep">·</span>
              <span>{{ detail.category || detail.main_category || "Kategori yok" }}</span>
              <span class="sep">·</span>
              <span>Stok: {{ detail.quantity ?? "—" }}</span>
              <template v-if="detail.ideasoft_seo_rule !== null">
                <span class="sep">·</span>
                <span class="seo-rule" title="IdeaSoft'un kendi SEO kural skoru">
                  IdeaSoft SEO: <b>{{ detail.ideasoft_seo_rule }}</b>
                </span>
              </template>
              <template v-if="detail.ideasoft_pushed_at">
                <span class="sep">·</span>
                <span class="pushed">IdeaSoft'a gönderildi · {{ detail.ideasoft_pushed_at.replace("T"," ").slice(5,16) }}</span>
              </template>
            </div>
          </div>
          <button
            v-if="sharedSku && shareRecipient"
            type="button"
            class="research-btn product-share-btn"
            :disabled="!shareRecipient.canSend || sharingProduct"
            :aria-busy="sharingProduct"
            :aria-label="`Ürün kartını ${shareRecipient.name} ile paylaş`"
            :title="shareRecipient.canSend ? `Ürün kartını ${shareRecipient.name} ile paylaş` : 'Sohbet hazır olduğunda paylaşabilirsiniz'"
            @click="shareSelectedProduct(shareRecipient)"
          >
            <Icon name="message" :size="14" aria-hidden="true" />
            <span>{{ sharingProduct ? "Paylaşılıyor…" : `${shareRecipient.name} ile paylaş` }}</span>
          </button>
        </div>

        <!-- ortak hedef kelime -->
        <div class="keyword-row">
          <label>
            <Icon name="tag" :size="14" :stroke-width="1.9" />
            Hedef Kelime
          </label>
          <input
            class="fx kw-input"
            :value="keyword"
            :disabled="productActionsLocked"
            @input="onKeyword"
            placeholder="ör. bluetooth kulaklık"
          />
          <button v-if="!detail.catalog_only" class="research-btn" title="Gerçek SEO verisiyle araştır" @click="showResearch = true">
            <Icon name="search" :size="13" :stroke-width="2" />
            SEO Araştır
          </button>
          <button
            v-if="!detail.catalog_only || detail.seo_revision != null"
            ref="comparisonButton"
            type="button"
            class="research-btn"
            aria-haspopup="dialog"
            title="7 günlük GSC sorgu karşılaştırmasını aç"
            @click="showComparison = true"
          >
            <Icon name="chartLine" :size="14" :stroke-width="1.9" />
            Sorgu Karşılaştır
          </button>
          <template v-if="store.productIdeasoftAvailable">
            <button
              class="research-btn"
              :disabled="productActionsLocked"
              title="Hedef kelimeyi ve varsa teknik tablo verisini IdeaSoft'tan getir"
              @click="store.pullIdeasoftKeyword()"
            >
              <Icon name="download" :size="13" :stroke-width="2" />
              Getir
            </button>
            <button
              class="research-btn"
              :disabled="productActionsLocked || !keyword.trim()"
              title="Hedef kelimeyi IdeaSoft’a gönder"
              @click="store.openIdeasoftPreview(['keyword'])"
            >
              <Icon name="upload" :size="13" :stroke-width="2" />
              Gönder
            </button>
          </template>
        </div>
        <div v-if="hasSeoConflict || conflictHistory.length" class="seo-conflict-row">
          <p v-if="hasSeoConflict" class="seo-conflict-label" role="status">
            <Icon name="alert" :size="14" aria-hidden="true" /> SEO taslağı eşitleme çakışması
          </p>
          <button v-if="hasSeoConflict" ref="conflictButton" type="button" class="research-btn"
            aria-haspopup="dialog" @click="openConflictModal('review')">Sürümleri karşılaştır</button>
          <button v-if="conflictHistory.length" ref="historyButton" type="button" class="research-btn"
            aria-haspopup="dialog" @click="openConflictModal('history')">
            <Icon name="clock" :size="14" aria-hidden="true" /> Saklanan düzenlemeler
          </button>
        </div>
      </header>

      <p v-if="detail.seo_revision != null" class="shared-seo-status" role="status">
        Ortak SEO taslağı · v{{ detail.seo_revision }}
        <span v-if="teamSeoSync.pending"> · {{ teamSeoSync.pending }} değişiklik gönderim bekliyor</span>
        <span v-if="teamSeoSync.conflicts"> · {{ teamSeoSync.conflicts }} ürünün düzenlemesi çakıştı</span>
      </p>
      <!-- feed değişikliği uyarısı + karşılaştırma: onaydan SONRA kaynak veri değişmişse çıkar -->
      <FeedChangeNotice v-if="detail.feed_changed" :changed="detail.feed_changed" />

      <ImageScoreCard :gallery="detail.gallery" :image-count="detail.image_count" />

      <MetaSeoCard
        :key="detail.sku"
        :title="title"
        :desc="desc"
        :search-kw="searchKw"
        :keyword="keyword"
        :meta-done="metaDone"
        :local-draft="Boolean(detail.local_meta_draft)"
        :model="hasMetaDraft ? detail.meta_model : null"
        :history="hasMetaDraft ? detail.meta_history : []"
        :badge="liveBadge"
        :locked="productActionsLocked"
        @update:title="onTitle"
        @update:desc="onDesc"
        @update:search-kw="onSearch"
        @toggle-done="store.toggleMetaDone()"
      />

      <DetailsSeoCard
        :details-html="(hasDetailsDraft ? detail.draft_details : null) ?? detail.details ?? ''"
        :keyword="keyword"
        :details-done="!sharedWithoutDraft && !detail.local_details_draft && detail.details_status === 'done'"
        :local-draft="Boolean(detail.local_details_draft)"
        :badge="sharedWithoutDraft ? 'eksik' : detail.details_badge"
        :image-count="detail.image_count"
        :conflicted="hasSeoConflict"
        :locked="productActionsLocked"
        :model="hasDetailsDraft ? detail.details_model : null"
        :history="hasDetailsDraft ? detail.details_history : []"
      />

      <TechTableCard
        ref="techTable"
        :source-text="detail.tech_source_text ?? ''"
        :specs="detail.tech_specs"
        :model="detail.tech_model"
        :tech-done="!sharedWithoutDraft && !detail.local_tech_draft && detail.tech_status === 'done'"
        :local-draft="Boolean(detail.local_tech_draft)"
        :badge="detail.tech_badge"
        :history="detail.tech_history"
        :conflicted="hasSeoConflict"
        :locked="productActionsLocked"
      />

      <!-- JSON-LD teknik tablodan besleniyor → hemen onun altında -->
      <SchemaCard />

      <template v-if="!detail.catalog_only || detail.seo_revision != null">
      <!-- İlgilenen kişiler de bir sonuçtur: üretim kartlarından sonra, geçmişten önce. -->
      <ProductContacts />

      <!-- "Ne yaptık, sonra ne oldu" — en altta: geçmiş, üretim kartlarının ardından okunur -->
      <OutcomeTimeline />
      <QueryComparisonModal
        v-if="showComparison"
        :sku="detail.sku"
        :product="detail.name"
        :keyword="keyword"
        @close="closeComparison"
      />
      </template>
    </div>

    <div v-else class="no-sel">
      <div class="no-sel-icon">
        <Icon name="fileEdit" :size="30" :stroke-width="1.6" />
      </div>
      <div class="no-sel-title">Soldan bir ürün seçin</div>
      <div class="no-sel-sub">
        Meta SEO ve Açıklama SEO kartlarını düzenlemek için listeden bir ürüne
        tıklayın veya <b>↑ ↓</b> ile gezinin.
      </div>
    </div>

    <IdeasoftPushModal />
    <ProductSeoConflictModal v-if="conflictModal" :sku="conflictModal.product.sku" :name="conflictModal.product.name"
      :mode="conflictModal.mode" :history="conflictHistory" :capture-edits="captureSeoEdits"
      @close="closeConflictModal" @accepted="adoptSeoVersion" />

    <SeoResearchPanel
      :open="showResearch"
      :keyword="keyword"
      @close="showResearch = false"
      @pick="onPickKeyword"
    />
  </section>
</template>

<style scoped>
:deep(.local-draft) {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin-top: 12px;
  color: var(--c-mid);
  font-size: 12px;
}
:deep(.local-draft button) {
  border: 0;
  background: transparent;
  padding: 0;
  font: inherit;
}
:deep(.local-draft button:disabled) {
  opacity: .55;
  cursor: default;
}
.shared-seo-status { margin: 10px 0; font-size: 12px; color: var(--c-mid); }
.seo-conflict-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.seo-conflict-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0 3px 0 0;
  color: var(--amber);
  font-size: 12px;
  font-weight: 600;
}
.detail {
  flex: 1;
  overflow-y: auto;
  min-width: 0;
  background: var(--c-bg);
}
.inner {
  max-width: 860px;
  margin: 0 auto;
  padding: 0 32px 48px;
}
.detail-header {
  position: sticky;
  top: 0;
  z-index: 2;
  margin: 0 -12px 4px;
  padding: 20px 12px 12px;
  background: var(--c-bg);
  border-bottom: 1px solid var(--c-border);
}
.prod-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}
.prod-head > div {
  flex: 1 1 14rem;
}
.product-share-btn {
  max-width: min(100%, 13rem);
}
.product-share-btn :deep(:is(svg, bl-icon)) {
  flex: none;
}
.product-share-btn span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.product-share-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
h1 {
  margin: 0;
  font-size: 19px;
  font-weight: 680;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--c-text);
}
.ext {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  color: var(--c-soft);
  cursor: pointer;
}
.ext:hover {
  background: var(--c-hover);
  color: var(--accent);
}
.meta-line {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 6px;
  font-size: 12.5px;
  color: var(--c-soft);
  flex-wrap: wrap;
}
.brand {
  color: var(--c-mid);
  font-weight: 560;
}
.sep {
  color: var(--c-faint);
}
.pushed {
  color: var(--green);
  font-weight: 560;
}
.seo-rule {
  color: var(--accent);
  font-weight: 560;
}
.research-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.keyword-row {
  margin-top: 16px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.keyword-row label {
  font-size: 12.5px;
  font-weight: 580;
  color: var(--c-mid);
  display: flex;
  align-items: center;
  gap: 6px;
}
.kw-input {
  flex: 1;
  min-width: 130px;
  max-width: 260px;
  height: 32px;
  padding: 0 11px;
  border: 1px solid var(--c-border);
  border-radius: 8px;
  background: var(--c-card);
  font-size: 13px;
  color: var(--c-text);
  outline: none;
}
.research-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--c-border);
  border-radius: 8px;
  background: var(--c-card);
  color: var(--c-mid);
  font-size: 12px;
  font-weight: 560;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease;
}
.research-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.no-sel {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--c-faint);
  padding: 40px;
}
.no-sel-icon {
  width: 64px;
  height: 64px;
  border-radius: 16px;
  background: var(--c-panel);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 18px;
  color: var(--c-faint);
}
.no-sel-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--c-soft);
}
.no-sel-sub {
  font-size: 13px;
  margin-top: 6px;
  color: var(--c-faint);
  text-align: center;
  max-width: 340px;
}
</style>
