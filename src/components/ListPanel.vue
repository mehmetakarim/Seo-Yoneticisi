<script setup lang="ts" generic="T">
/**
 * Liste ekranlarının ortak sol paneli (Ürünler · Kategoriler · Markalar · İçerikler ·
 * Kişiler · Teklifler). Arama `bl-input`, filtreler `bl-tag`, satırlar `bl-table`,
 * sayfalama `bl-pagination`. Ekranlar yalnızca satırın içeriğini verir; panelin
 * geometrisi ve davranışı tek yerde durur.
 */
import { computed, ref, watch } from "vue";

export interface ListFilter {
  key: string;
  label: string;
  count?: number;
}

const props = withDefaults(
  defineProps<{
    items: T[];
    itemKey: (item: T) => string | number;
    selectedKey?: string | number | null;
    /** Verilmezse arama kutusu çizilmez. */
    searchPlaceholder?: string;
    filters?: ListFilter[];
    pageSize?: number;
    /** Satıra ek sınıf (ör. arşivlenmiş kayıt). */
    rowClass?: (item: T) => string | undefined;
  }>(),
  { selectedKey: null, searchPlaceholder: "", filters: () => [], pageSize: 15, rowClass: undefined },
);
const search = defineModel<string>("search", { default: "" });
const filter = defineModel<string>("filter", { default: "" });
const emit = defineEmits<{ select: [item: T] }>();

const searchInput = ref<HTMLElement | null>(null);
defineExpose({ focusSearch: () => searchInput.value?.focus() });

const page = ref(1);
const pageCount = computed(() => Math.max(1, Math.ceil(props.items.length / props.pageSize)));
const pageItems = computed(() => props.items.slice((page.value - 1) * props.pageSize, page.value * props.pageSize));
watch(pageCount, (count) => { if (page.value > count) page.value = 1; });
// Arama ve filtre değişince ilk sayfaya dönülür; seçim değişince seçili kaydın sayfasına geçilir.
watch([search, filter], () => { page.value = 1; });
watch(
  () => [props.selectedKey, props.items.length] as const,
  ([key]) => {
    if (key === null || key === undefined) return;
    const index = props.items.findIndex((item) => props.itemKey(item) === key);
    if (index >= 0) page.value = Math.floor(index / props.pageSize) + 1;
  },
  { immediate: true },
);

function onPage(event: Event) {
  page.value = (event as CustomEvent<{ selectedPage: number }>).detail.selectedPage;
}
/** bl-tag tıklanınca kendi seçimini çevirir; gerçek durum `filter` değeridir. */
function pickFilter(event: Event, key: string) {
  filter.value = key;
  const tag = event.currentTarget as HTMLElement & { selected: boolean };
  queueMicrotask(() => { tag.selected = filter.value === key; });
}
</script>

<template>
  <section class="list-panel">
    <div v-if="searchPlaceholder || $slots.toolbar" class="lp-top">
      <bl-input
        v-if="searchPlaceholder"
        ref="searchInput"
        class="lp-search"
        icon="search"
        :placeholder="searchPlaceholder"
        :value="search"
        @bl-input="search = ($event as CustomEvent<string>).detail"
      />
      <slot name="toolbar" />
    </div>

    <div v-if="filters.length || $slots.filters" class="lp-filters">
      <bl-tag
        v-for="item in filters"
        :key="item.key"
        size="small"
        variant="selectable"
        :selected="filter === item.key"
        @bl-tag-click="pickFilter($event, item.key)"
      >
        {{ item.label }}<span v-if="item.count !== undefined" class="lp-count">{{ item.count }}</span>
      </bl-tag>
      <slot name="filters" />
    </div>

    <slot name="summary" />

    <div class="lp-rows om-scroll">
      <slot name="body">
        <bl-table v-if="items.length" class="dense lp-table">
          <bl-table-body>
            <bl-table-row
              v-for="item in pageItems"
              :key="itemKey(item)"
              class="lp-row"
              :class="[{ sel: itemKey(item) === selectedKey }, rowClass?.(item)]"
              @click="emit('select', item)"
            >
              <bl-table-cell>
                <div class="lp-main"><slot name="row" :item="item" /></div>
              </bl-table-cell>
              <bl-table-cell v-if="$slots.meta" class="lp-meta">
                <span class="cell-end"><slot name="meta" :item="item" /></span>
              </bl-table-cell>
            </bl-table-row>
          </bl-table-body>
        </bl-table>
        <div v-else class="empty"><slot name="empty" /></div>
      </slot>
    </div>

    <div v-if="items.length > pageSize" class="lp-pager">
      <bl-pagination .currentPage="page" .totalItems="items.length" .itemsPerPage="pageSize" @bl-change="onPage" />
    </div>

    <slot name="footer" />
  </section>
</template>

<style scoped>
.lp-top {
  display: flex;
  align-items: center;
  gap: var(--bl-size-2xs);
  padding: var(--bl-size-xs) var(--bl-size-xs) var(--bl-size-2xs);
}
.lp-search { flex: 1; min-width: 0; }
.lp-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bl-size-3xs);
  padding: 0 var(--bl-size-xs) var(--bl-size-2xs);
}
.lp-count { margin-inline-start: var(--bl-size-3xs); opacity: 0.7; font-variant-numeric: tabular-nums; }
.lp-rows { flex: 1; min-height: 0; overflow-y: auto; padding: 0 var(--bl-size-xs) var(--bl-size-xs); }
.lp-table { height: auto; }
.lp-table bl-table-cell { border-inline-start: none; }
.lp-row { cursor: pointer; }
.lp-main { min-width: 0; }
.lp-meta { width: 1%; }
.lp-pager {
  display: flex;
  justify-content: center;
  padding: var(--bl-size-2xs) var(--bl-size-xs);
  border-top: 1px solid var(--bl-color-neutral-lighter);
}
</style>
