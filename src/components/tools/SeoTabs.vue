<script setup lang="ts">
/**
 * SEO ekranının sekme şeridi. Yedi rapor eskiden yedi menü öğesiydi; sayfa anahtarları ve
 * bileşenleri aynen duruyor, yalnızca ulaşım buraya taşındı. Şerit sayfa geçişinin DIŞINDA
 * çizilir: sekme değişirken yerinde durur, yalnızca içerik değişir.
 */
import { computed } from "vue";
import { useStore } from "../../store";
import { tabsOf, type Page } from "../../navigation";

const store = useStore();
const tabs = computed(() => tabsOf(store.page));

/** Sekmedeki sayı her zaman o rapordaki satır adedi. */
const counts = computed<Partial<Record<Page, number>>>(() => {
  const report = store.opportunity;
  if (!report) return {};
  return {
    opportunities: report.opportunities?.length ?? 0,
    striking: report.striking?.length ?? 0,
    decay: report.decay?.length ?? 0,
    cannibal: report.cannibalization?.length ?? 0,
    eol: report.eol?.length ?? 0,
    contentgap: report.content_gaps?.length,
  };
});

function move(event: KeyboardEvent, index: number) {
  const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const next = tabs.value[(index + step + tabs.value.length) % tabs.value.length];
  store.page = next.key;
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-seo-tab="${next.key}"]`)?.focus());
}
</script>

<template>
  <div v-if="tabs.length" class="seo-tabs om-scroll-x" role="tablist" aria-label="SEO raporları">
    <button v-for="(tab, index) in tabs" :key="tab.key" type="button" role="tab" class="seo-tab"
      :class="{ active: store.page === tab.key }" :aria-selected="store.page === tab.key"
      :tabindex="store.page === tab.key ? 0 : -1" :data-seo-tab="tab.key"
      @click="store.page = tab.key" @keydown="move($event, index)">
      {{ tab.label }}
      <span v-if="counts[tab.key] !== undefined" class="seo-tab-count">{{ counts[tab.key] }}</span>
    </button>
  </div>
</template>

<style scoped>
.seo-tabs {
  flex: none;
  display: flex;
  gap: 4px;
  padding: 0 clamp(12px, 2vw, 32px);
  border-bottom: 1px solid var(--c-border);
  background: var(--c-panel);
  overflow-x: auto;
}
.seo-tab {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 12px 12px 10px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--c-mid);
  font: inherit;
  font-size: var(--bl-font-size-m);
  font-weight: var(--bl-font-weight-medium);
  white-space: nowrap;
  cursor: pointer;
}
.seo-tab:hover { color: var(--c-text); }
.seo-tab.active { color: var(--accent); border-bottom-color: var(--accent); font-weight: var(--bl-font-weight-semibold); }
.seo-tab:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; border-radius: var(--bl-border-radius-m); }
.seo-tab-count {
  min-width: 20px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--c-chip);
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-medium);
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.seo-tab.active .seo-tab-count { background: var(--accent-tint); color: var(--accent); }
</style>
