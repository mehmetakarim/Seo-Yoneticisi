<script setup lang="ts">
import { computed, ref, onBeforeUnmount, onMounted, watch } from "vue";
import { teamQuotes, type TeamQuoteVersion } from "../../teamQuotes";
import Icon from "../Icon.vue";
import ModalShell from "../ModalShell.vue";

const props = defineProps<{ quoteId: string; quoteNumber: string }>();
const emit = defineEmits<{ close: [] }>();
const surface = ref<HTMLElement | null>(null);
const records = ref<{ versions: TeamQuoteVersion[]; cached: boolean } | null>(null);
const versionNumber = ref<number | null>(null);
const loading = ref(false);
const message = ref("");
const selected = computed(() => records.value?.versions.find((version) => version.version === versionNumber.value));
let request: AbortController | undefined;
let app: HTMLElement | null;
let wasInert = false;

const dialog = () => surface.value?.querySelector<HTMLElement>('[role="dialog"]');

onMounted(() => {
  app = document.getElementById("app");
  if (app) {
    wasInert = app.inert;
  }
  const element = dialog();
  element?.setAttribute("aria-modal", "true");
  element?.setAttribute("tabindex", "-1");
  element?.focus({ preventScroll: true });
});

onBeforeUnmount(() => {
  request?.abort();
  if (app) app.inert = wasInert;
});

async function loadHistory() {
  request?.abort();
  const controller = new AbortController();
  const quoteId = props.quoteId;
  request = controller;
  records.value = null;
  loading.value = true;
  message.value = "";
  const current = () => request === controller && !controller.signal.aborted && props.quoteId === quoteId;
  try {
    const cached = await teamQuotes.history(quoteId, controller.signal, true).catch(() => null);
    if (!current()) return;
    if (cached) {
      records.value = cached;
      if (!cached.versions.some(({ version }) => version === versionNumber.value)) {
        versionNumber.value = cached.versions[0]?.version ?? null;
      }
    }
    const result = await teamQuotes.history(quoteId, controller.signal);
    if (!current()) return;
    if (!result.versions.some(({ version }) => version === versionNumber.value)) {
      versionNumber.value = result.versions[0]?.version ?? null;
    }
    records.value = result;
  } catch (error) {
    if (current() && !(error instanceof Error && error.name === "AbortError")) {
      message.value = error instanceof Error ? error.message : "Gönderim geçmişi alınamadı.";
    }
  } finally {
    if (current()) loading.value = false;
  }
}

watch(() => props.quoteId, () => {
  versionNumber.value = null;
  void loadHistory();
}, { immediate: true });

function refresh() {
  dialog()?.focus({ preventScroll: true });
  void loadHistory();
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    emit("close");
    return;
  }
  if (event.key !== "Tab") return;
  const focusable = Array.from(surface.value?.querySelectorAll<HTMLElement>('button:not(:disabled), bl-button:not([disabled]):not([loading]), bl-select:not([disabled]), bl-input:not([disabled]), bl-textarea:not([disabled]), bl-checkbox:not([disabled]), [tabindex="0"]') ?? []);
  const index = focusable.indexOf(document.activeElement as HTMLElement);
  if (index >= 0 && (event.shiftKey ? index > 0 : index < focusable.length - 1)) return;
  event.preventDefault();
  (event.shiftKey ? focusable[focusable.length - 1] : focusable[0])?.focus();
}

const timestampFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short" });
const validUntilFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeZone: "UTC" });
const quantityFormat = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 6 });
const priceFormat = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const taxFormat = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 2 });

function timestamp(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? timestampFormat.format(date) : "";
}

function validUntil(value: string | null) {
  const date = new Date(`${value?.slice(0, 10) ?? ""}T00:00:00Z`);
  return Number.isFinite(date.getTime()) ? validUntilFormat.format(date) : "—";
}

function price(value: number | null, currency: string) {
  return value === null ? "—" : `${priceFormat.format(value)}${currency ? ` ${currency}` : ""}`;
}
</script>

<template>
  <Teleport to="body">
    <div ref="surface" class="quote-history-surface" @keydown.stop="onKeydown">
      <ModalShell
        open
        scroll
        icon="clock"
        label="Gönderim geçmişi"
        title="Gönderim geçmişi"
        :sub="quoteNumber"
        :width="720"
        @close="emit('close')"
      >
        <p v-if="loading" class="history-state" role="status">
          <Icon name="loader" :size="16" class="spin" aria-hidden="true" /> {{ records ? "Gönderim geçmişi güncelleniyor…" : "Gönderim geçmişi yükleniyor…" }}
        </p>
        <p v-if="message" class="history-state history-error" role="alert">
          <Icon name="alert" :size="16" aria-hidden="true" /> {{ message }}
        </p>
        <template v-if="records">
          <p v-if="records.cached" class="history-cache" role="status">
            <Icon name="clock" :size="14" aria-hidden="true" /> Bu cihazda saklanan gönderim geçmişi gösteriliyor.
          </p>
          <div v-if="selected" class="history-layout" :class="{ 'with-versions': records.versions.length > 1 }">
            <nav v-if="records.versions.length > 1" class="version-list om-scroll" aria-label="Gönderim sürümleri">
              <button
                v-for="version in records.versions"
                :key="version.version"
                class="version-action"
                type="button"
                :aria-current="versionNumber === version.version ? 'true' : undefined"
                @click="versionNumber = version.version"
              >
                <strong>Sürüm {{ version.version }}</strong>
                <time v-if="timestamp(version.at)" :datetime="version.at">{{ timestamp(version.at) }}</time>
              </button>
            </nav>
            <article class="version-detail" :aria-label="`Sürüm ${selected.version}`">
              <div class="version-heading">
                <h3>Sürüm {{ selected.version }}</h3>
                <time v-if="timestamp(selected.at)" :datetime="selected.at">{{ timestamp(selected.at) }}</time>
              </div>
              <dl class="version-facts">
                <div><dt>Teklif numarası</dt><dd>{{ selected.snapshot_json.quote.no || "—" }}</dd></div>
                <div><dt>Para birimi</dt><dd>{{ selected.snapshot_json.quote.currency || "—" }}</dd></div>
                <div><dt>Geçerlilik</dt><dd>{{ validUntil(selected.snapshot_json.quote.valid_until) }}</dd></div>
              </dl>
              <div v-if="selected.snapshot_json.items.length" class="version-lines om-scroll-x" tabindex="0">
                <bl-table class="dense" aria-label="Gönderilen teklifin kalemleri">
                  <bl-table-header>
                    <bl-table-row><bl-table-header-cell>Kalem</bl-table-header-cell><bl-table-header-cell><span class="cell-end">Adet</span></bl-table-header-cell><bl-table-header-cell><span class="cell-end">Birim fiyat</span></bl-table-header-cell><bl-table-header-cell><span class="cell-end">KDV</span></bl-table-header-cell></bl-table-row>
                  </bl-table-header>
                  <bl-table-body>
                    <bl-table-row v-for="(item, index) in selected.snapshot_json.items" :key="index">
                      <bl-table-cell class="row-head">{{ item.name || "—" }}</bl-table-cell>
                      <bl-table-cell><span class="cell-end">{{ item.qty === null ? "—" : quantityFormat.format(item.qty) }}</span></bl-table-cell>
                      <bl-table-cell><span class="cell-end">{{ price(item.unit_price, selected.snapshot_json.quote.currency) }}</span></bl-table-cell>
                      <bl-table-cell><span class="cell-end">{{ item.tax_rate === null ? "—" : taxFormat.format(item.tax_rate / 100) }}</span></bl-table-cell>
                    </bl-table-row>
                  </bl-table-body>
                </bl-table>
              </div>
              <p v-else class="history-state no-lines">Bu sürümün kayıtlı teklif kalemi yok.</p>
              <div v-if="selected.snapshot_json.quote.note.trim()" class="version-note">
                <h4>Teklif notu</h4>
                <p>{{ selected.snapshot_json.quote.note }}</p>
              </div>
            </article>
          </div>
          <p v-else class="history-state" role="status">
            <Icon name="clock" :size="16" aria-hidden="true" />
            {{ records.cached ? "Bu teklif için cihazda saklanan bir gönderim sürümü yok." : "Bu teklif için henüz bir gönderim sürümü yok." }}
          </p>
        </template>

        <template #footer>
          <bl-button variant="secondary" kind="neutral" @bl-click="emit('close')">Kapat</bl-button>
          <bl-button v-if="message || records?.cached" variant="secondary" kind="neutral" icon="change" @bl-click="refresh">Yenile</bl-button>
        </template>
      </ModalShell>
    </div>
  </Teleport>
</template>

<style scoped>
.quote-history-surface :deep(.modal:focus) { outline: 0; }
.quote-history-surface button:focus-visible, .version-lines:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.history-state, .history-cache {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 46px;
  margin: 0;
  padding: 12px 12px;
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-list);
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
  line-height: 1.45;
}
.history-state > :is(svg, bl-icon), .history-cache > :is(svg, bl-icon) { flex: none; }
.history-cache { min-height: 0; color: var(--warn-text); background: var(--warn-bg); border-color: var(--warn-border); }
.history-error { color: var(--badge-eksik-c); background: var(--badge-eksik-bg); border-color: var(--badge-eksik-bg); }
.history-layout { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); align-items: start; }
.history-layout.with-versions { grid-template-columns: minmax(132px, 1fr) minmax(0, 3fr); }
.version-list { display: grid; gap: 4px; max-height: 52vh; overflow-y: auto; padding: 4px; }
.version-action {
  display: grid;
  gap: 4px;
  min-height: 50px;
  padding: 8px 8px;
  border: 1px solid transparent;
  border-radius: var(--bl-border-radius-l);
  background: var(--c-list);
  color: var(--c-text);
  text-align: left;
  cursor: pointer;
}
.version-action:hover { background: var(--c-hover); }
.version-action[aria-current="true"] { background: var(--accent-tint); border-color: var(--accent-tint); }
.version-action strong { font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-semibold); }
.version-action time, .version-heading time { color: var(--c-mid); font-size: var(--bl-font-size-s); font-variant-numeric: tabular-nums; }
.version-detail { display: grid; gap: 12px; min-width: 0; padding: 12px; border: 1px solid var(--c-border); border-radius: var(--bl-border-radius-l); }
.version-heading { display: flex; justify-content: space-between; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
.version-heading h3 { margin: 0; color: var(--c-text); font-size: var(--bl-font-size-m); font-weight: var(--bl-font-weight-semibold); }
.version-facts { display: grid; margin: 0; padding: 12px; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 105px), 1fr)); background: var(--c-list); border-radius: var(--bl-border-radius-l); }
.version-facts dt { color: var(--c-mid); font-size: var(--bl-font-size-s); }
.version-facts dd { margin: 2px 0 0; color: var(--c-text); font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-semibold); overflow-wrap: anywhere; }
.version-lines { overflow: auto; }
.no-lines { min-height: 0; padding: 8px 8px; }
.version-note h4 { margin: 0 0 4px; color: var(--c-text); font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-semibold); }
.version-note p { margin: 0; color: var(--c-mid); font-size: var(--bl-font-size-s); line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 650px) {
  .history-layout.with-versions { grid-template-columns: minmax(0, 1fr); }
  .version-list { grid-template-columns: repeat(auto-fit, minmax(min(100%, 120px), 1fr)); max-height: 28vh; }
}
</style>
