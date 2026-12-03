<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useStore } from "../store";
import type { MetaBadge, ProductDetail, TechGroup, TechVersionMeta } from "../types";
import { BADGE_LABEL } from "../validation";
import Icon from "./Icon.vue";
import SeoCard from "./SeoCard.vue";
import VersionHistory from "./VersionHistory.vue";

const props = defineProps<{
  sourceText: string;
  specs: TechGroup[] | null;
  techDone: boolean;
  localDraft: boolean;
  locked: boolean;
  badge: MetaBadge;
  history: TechVersionMeta[];
  /** İçeriği üreten Gemini modeli (null = henüz üretilmedi). */
  model: string | null;
  conflicted?: boolean;
}>();

const store = useStore();
const canComplete = computed(() => props.techDone || store.canCompleteProductDraft("tech"));

const source = ref("");
const editing = ref(false);
const histOpen = ref(false);
let srcTimer: number | undefined;
let pendingSource: { detail: ProductDetail; text: string } | undefined;
let sourceSave: Promise<boolean> | undefined;

function flushSource() {
  window.clearTimeout(srcTimer);
  srcTimer = undefined;
  const pending = pendingSource;
  if (!pending) return sourceSave ?? Promise.resolve(true);
  pendingSource = undefined;
  const saving = (sourceSave ?? Promise.resolve(true)).then(() => store.saveTechSource(pending.detail, pending.text));
  sourceSave = saving;
  void saving.then(() => {
    if (sourceSave === saving) sourceSave = undefined;
  });
  return saving;
}

async function captureSeoConflictSource(detail: ProductDetail) {
  if (pendingSource?.detail === detail) {
    window.clearTimeout(srcTimer);
    srcTimer = undefined;
  }
  await sourceSave;
  if (store.detail !== detail || store.selectedSku !== detail.sku) return undefined;
  if (source.value !== (detail.tech_source_text ?? "")) return source.value;
}

function clearSeoConflictSource(detail: ProductDetail) {
  if (pendingSource?.detail === detail) {
    window.clearTimeout(srcTimer);
    srcTimer = undefined;
    pendingSource = undefined;
  }
  if (store.detail === detail) source.value = detail.tech_source_text ?? "";
}

defineExpose({ captureSeoConflictSource, clearSeoConflictSource });

watch(
  [() => store.selectedSku, () => store.detail?.team_seo_scope],
  () => {
    void flushSource();
    source.value = props.sourceText ?? "";
    editing.value = false;
    histOpen.value = false;
  },
  { immediate: true },
);
watch(() => props.sourceText, (text) => {
  if (!props.conflicted && !pendingSource && !sourceSave) source.value = text ?? "";
});
onBeforeUnmount(() => { void flushSource(); });

const groups = computed(() => props.specs ?? []);
const rowCount = computed(() => groups.value.reduce((a, g) => a + g.rows.length, 0));
const hasSpecs = computed(() => rowCount.value > 0);
const badgeStyle = computed(() => {
  const variant = props.localDraft ? "bekliyor" : props.badge;
  return { background: `var(--badge-${variant}-bg)`, color: `var(--badge-${variant}-c)` };
});

function selectedProductGuard() {
  const sku = store.selectedSku;
  const detail = store.detail;
  return () => store.selectedSku === sku && store.detail === detail;
}

function onSource(e: Event) {
  const detail = store.detail;
  if (!detail || detail.sku !== store.selectedSku) return;
  const text = (e.target as HTMLTextAreaElement).value;
  source.value = text;
  if (pendingSource && pendingSource.detail !== detail) void flushSource();
  pendingSource = { detail, text };
  window.clearTimeout(srcTimer);
  srcTimer = window.setTimeout(flushSource, 600);
}

async function structure() {
  const stillSelected = selectedProductGuard();
  const text = source.value;
  if (await flushSource() && stillSelected()) await store.structureTech(text);
}

async function toggleDone() {
  const stillSelected = selectedProductGuard();
  if (await flushSource() && stillSelected()) await store.toggleTechDone();
}

async function sendToIdeasoft() {
  const stillSelected = selectedProductGuard();
  if (await flushSource() && stillSelected()) await store.openIdeasoftPreview(["tech"]);
}

async function discardDraft() {
  const detail = store.detail;
  if (!detail) return;
  const stillSelected = selectedProductGuard();
  if (await flushSource() && stillSelected()) await store.discardProductDraft(detail, "tech");
}

const copied = ref(false);
async function copyHtml() {
  if (!store.selectedSku) return;
  try {
    const html = await store.techHtml();
    await writeText(html);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1600);
  } catch (e) {
    store.toast(String(e), "error");
  }
}

// --- satır düzenleme ---
function edit(gi: number, ri: number, field: "label" | "value", e: Event) {
  const cell = e.currentTarget as HTMLElement;
  const old = groups.value[gi]?.rows[ri]?.[field];
  if (old === undefined || cell.innerText.trim() === old) return;
  if (props.locked) {
    cell.innerText = old;
    return;
  }
  const next = groups.value.map((g) => ({ group: g.group, rows: g.rows.map((r) => ({ ...r })) }));
  next[gi].rows[ri][field] = cell.innerText.trim();
  cell.innerText = old;
  store.saveTechSpecs(next);
}
// --- sürüm geçmişi ---
async function restore(i: number) {
  if (props.locked) return;
  const stillSelected = selectedProductGuard();
  histOpen.value = false;
  if (await flushSource() && stillSelected()) await store.restoreTechVersion(i);
}

function removeRow(gi: number, ri: number) {
  if (props.locked) return;
  const next = groups.value
    .map((g, i) => ({
      group: g.group,
      rows: g.rows.filter((_, j) => !(i === gi && j === ri)),
    }))
    .filter((g) => g.rows.length > 0);
  store.saveTechSpecs(next);
}
</script>

<template>
  <SeoCard
    icon="clipboardList"
    title="Teknik Tablo"
    sub="Web site teknik özellik alanı için"
    :badge-label="localDraft ? 'Yerel taslak' : BADGE_LABEL[badge]"
    :badge-style="badgeStyle"
    :model="model"
    stack
  >
      <!-- Üst bilgi şeridi (DetailsSeoCard ile aynı düzen) -->
      <div class="info-row">
        <span class="info">
          <Icon name="info" :size="13" />
          Yalnızca yapıştırılan metindeki değerler kullanılır — özellik uydurulmaz.
        </span>
        <button v-if="hasSpecs" class="copy" :class="{ ok: copied }" @click="copyHtml">
          <Icon name="copy" :size="12" />
          {{ copied ? "Kopyalandı" : "HTML kopyala" }}
        </button>
      </div>

      <!-- Kaynak metin -->
      <div class="src-block" v-if="!hasSpecs || editing">
        <label class="lbl">
          <Icon name="fileText" :size="13" />
          Üreticinin resmi teknik özellik metnini yapıştırın
        </label>
        <textarea
          class="fx src"
          :value="source"
          :disabled="locked"
          @input="onSource"
          rows="7"
          placeholder="Örn. üreticinin ürün sayfasındaki teknik özellik bölümünü kopyalayıp buraya yapıştırın…"
        ></textarea>
      </div>

      <!-- Doğrulanamayan satır uyarısı -->
      <div v-if="store.techDropped.length" class="warn">
        <Icon name="alert" :size="13" />
        {{ store.techDropped.length }} satır kaynak metinde doğrulanamadığı için atlandı:
        <b>{{ store.techDropped.slice(0, 6).join(", ") }}</b>
      </div>

      <!-- Sonuç tablosu -->
      <div v-if="hasSpecs" class="preview om-scroll">
        <div v-for="(g, gi) in groups" :key="gi" class="grp">
          <div class="grp-title">{{ g.group }}</div>
          <div v-for="(r, ri) in g.rows" :key="ri" class="row">
            <div
              class="cell lab"
              :contenteditable="!locked"
              spellcheck="false"
              @blur="edit(gi, ri, 'label', $event)"
            >{{ r.label }}</div>
            <div
              class="cell val"
              :contenteditable="!locked"
              spellcheck="false"
              @blur="edit(gi, ri, 'value', $event)"
            >{{ r.value }}</div>
            <button class="del" title="Satırı sil" :disabled="locked" @click="removeRow(gi, ri)">
              <Icon name="x" :size="12" :stroke-width="2.4" />
            </button>
          </div>
        </div>
      </div>

      <div v-if="hasSpecs" class="meta-line">
        <span>{{ rowCount }} satır · {{ groups.length }} grup</span>
        <span class="sep">·</span>
        <a class="link" @click="editing = !editing">
          {{ editing ? "kaynak metni gizle" : "kaynak metni düzenle" }}
        </a>
        <template v-if="history.length">
          <span class="sep">·</span>
          <a class="link" @click="histOpen = !histOpen">
            önceki sürümler ({{ history.length }})
          </a>
        </template>
        <span class="hint">hücrelere tıklayarak düzenleyebilirsiniz</span>
      </div>

      <VersionHistory
        v-if="histOpen && history.length"
        :items="history.map((v) => ({ at: v.at, summary: `${v.rows} satır · ${v.groups} grup`, model: v.model }))"
        noun="tablo"
        @restore="restore"
      />

      <div v-if="localDraft" class="local-draft">
        <span role="status">{{ canComplete
          ? "IdeaSoft’ta doğrulandı. Tamamlandığında ekiple eşitlenir."
          : "Tamamlamadan önce IdeaSoft’a gönderin." }}</span>
        <button type="button" class="link" :disabled="locked" @click="discardDraft">Taslağı sil</button>
      </div>

    <template #actions>
      <button
        class="gen"
        :class="{ busy: store.techStructuring }"
        :disabled="locked || !source.trim()"
        @click="structure"
      >
        <Icon
          :name="store.techStructuring ? 'loader' : 'sparkles'"
          :size="15"
          :stroke-width="store.techStructuring ? 2.2 : 1.9"
          :class="{ spin: store.techStructuring }"
        />
        {{ store.techStructuring ? "Yapılandırılıyor…" : hasSpecs ? "Yeniden Yapılandır" : "Yapılandır" }}
      </button>
        <button
          v-if="store.productIdeasoftAvailable"
          class="is-push"
          :disabled="locked || !hasSpecs"
          title="Bu kartın içeriğini IdeaSoft’a gönder"
          @click="sendToIdeasoft"
        >
          <Icon name="upload" :size="14" />
          IdeaSoft'a Gönder
        </button>
      <div style="flex:1"></div>
      <button class="done" :class="{ active: techDone }" :disabled="locked || !canComplete"
        :title="!canComplete ? 'Önce IdeaSoft’a gönderin' : undefined" @click="toggleDone">
        <Icon name="badgeCheck" :size="15" :stroke-width="2.2" />
        {{ techDone ? "Tablo tamamlandı ✓" : "Tabloyu Tamamlandı işaretle" }}
      </button>
    </template>
  </SeoCard>
</template>

<style scoped>
/* Kart kabuğu diğer üç kartla birebir aynı */
.lbl {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 580;
  color: var(--c-mid);
  margin-bottom: 7px;
}
.src {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--c-border);
  border-radius: 9px;
  background: var(--c-input);
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--c-text);
  outline: none;
  resize: vertical;
  font-family: inherit;
}
.info-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.info {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  color: var(--c-soft);
}
.copy {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--c-border);
  border-radius: 7px;
  background: var(--c-input);
  color: var(--c-mid);
  font-size: 11.5px;
  font-weight: 560;
  cursor: pointer;
}
.copy:hover {
  background: var(--c-hover);
}
.copy.ok {
  color: var(--green);
  border-color: var(--green);
}
/* Yalnızca yerel fark; gerisi styles.css'teki `.warn` temelinden gelir. */
.warn {
  flex-wrap: wrap;
}
.preview {
  max-height: 420px;
  overflow-y: auto;
  border: 1px solid var(--c-border-soft);
  border-radius: 10px;
  background: var(--c-list);
  padding: 4px 0;
}
.grp {
  animation: popIn 0.22s ease both;
}
.grp-title {
  font-size: 11.5px;
  font-weight: 660;
  color: var(--c-mid);
  background: var(--c-chip);
  padding: 7px 12px;
  position: sticky;
  top: 0;
}
.row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--c-border-soft);
}
.row:last-child {
  border-bottom: 0;
}
.cell {
  font-size: 12.5px;
  line-height: 1.5;
  outline: none;
  border-radius: 5px;
  padding: 2px 4px;
  overflow-wrap: anywhere;
}
.cell:focus {
  background: var(--accent-tint);
}
.lab {
  width: 35%;
  flex: none;
  color: var(--c-mid);
  font-weight: 550;
}
.val {
  flex: 1;
  color: var(--c-text);
  font-variant-numeric: tabular-nums;
}
.del {
  flex: none;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--c-faint);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
}
.row:hover .del {
  opacity: 1;
}
.del:hover {
  background: var(--badge-eksik-bg);
  color: var(--red);
}
.meta-line {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  color: var(--c-soft);
  flex-wrap: wrap;
}
.sep {
  color: var(--c-faint);
}
.link {
  color: var(--accent);
  cursor: pointer;
  font-weight: 560;
}
.link:hover {
  text-decoration: underline;
}
.hint {
  color: var(--c-faint);
  margin-left: auto;
}
/* Sürüm geçmişi */
/* MetaSeoCard/DetailsSeoCard ile birebir aynı birincil buton */
.gen {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  padding: 0 16px;
  border: none;
  border-radius: 9px;
  background: var(--accent);
  color: #fff;
  font-size: 13px;
  font-weight: 590;
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
}
.gen:hover {
  filter: brightness(1.05);
}
.gen.busy {
  opacity: 0.75;
  cursor: default;
}
.gen:disabled:not(.busy) {
  opacity: 0.45;
  cursor: not-allowed;
}
.ghost {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 38px;
  padding: 0 14px;
  border: 1px solid var(--c-border);
  border-radius: 9px;
  background: var(--c-input);
  color: var(--c-mid);
  font-size: 12.5px;
  font-weight: 560;
  cursor: pointer;
}
.ghost:hover {
  background: var(--c-hover);
}
.done {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 38px;
  padding: 0 14px;
  border: 1px solid var(--badge-uygun-bg);
  border-radius: 9px;
  background: var(--badge-uygun-bg);
  color: var(--green);
  font-size: 12.5px;
  font-weight: 580;
  cursor: pointer;
}
.done.active {
  border-color: var(--green);
}
.is-push {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 38px;
  padding: 0 14px;
  border: 1px solid var(--c-border);
  border-radius: 9px;
  background: var(--c-input);
  color: var(--c-mid);
  font-size: 12.5px;
  font-weight: 560;
  cursor: pointer;
}
.is-push:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.is-push:disabled {
  opacity: 0.5;
  cursor: default;
}
.done:disabled {
  opacity: .55;
  cursor: default;
}
</style>
