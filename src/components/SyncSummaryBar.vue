<script setup lang="ts">
import { computed } from "vue";
import { useStore } from "../store";
import { teamUser, teamWorkspace } from "../teamConnection";
import Icon from "./Icon.vue";

const store = useStore();

const chips = computed(() => {
  const s = store.lastSync;
  if (!s) return [];
  return [
    { label: "Aktif", value: s.active, color: "var(--green)" },
    { label: "Eklenen", value: s.added, color: "var(--c-mid)" },
    { label: "Güncellenen", value: s.updated, color: "var(--c-mid)" },
    { label: "Silinen (düşen)", value: s.deleted, color: "var(--c-soft)" },
    { label: "Mükerrer atlanan", value: s.duplicate_skipped, color: "var(--c-soft)" },
  ];
});
</script>

<template>
  <div v-if="store.productCatalogRevision !== null" class="bar">
    <span class="lead">Ortak katalog</span>
    <span>{{ store.allRows.length }} ürün · Sürüm {{ store.productCatalogRevision }}</span>
    <span class="chip">Ortak SEO taslakları</span>
  </div>
  <div v-else-if="(!teamUser || !teamWorkspace) && store.showSummary && store.lastSync" class="bar">
    <Icon name="check" :size="14" :stroke-width="2.4" style="color: var(--bl-color-success)" />
    <span class="lead">Feed güncellendi</span>
    <span v-for="(c, i) in chips" :key="i" class="chip">
      {{ c.label }} <b :style="{ color: c.color }">{{ c.value }}</b>
    </span>
  </div>
</template>

<style scoped>
.bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 24px;
  background: var(--c-list);
  border-bottom: 1px solid var(--c-border-soft);
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
  animation: popIn 0.25s ease;
  flex-wrap: wrap;
}
.lead {
  color: var(--c-mid);
  font-weight: var(--bl-font-weight-medium);
  margin-right: 2px;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  background: var(--c-chip);
  border-radius: var(--bl-border-radius-pill);
}
.chip b {
  font-weight: var(--bl-font-weight-semibold);
}
</style>
