<script setup lang="ts" generic="T">
/**
 * Liste ekranlarının ortak sol paneli (Ürünler · Kategoriler · Markalar · İçerikler ·
 * Kişiler · Teklifler). Arama `bl-input`, filtreler `bl-tag`, satırlar `bl-table`,
 * sayfalama `bl-pagination`. Ekranlar yalnızca satırın içeriğini verir; panelin
 * geometrisi ve davranışı tek yerde durur.
 *
 * **Tek düzen, her ekranda aynı sırayla:**
 *   1. arama + ekranın eylem düğmeleri
 *   2. durum etiketleri (`filters`, ek etiketler `#filters`)
 *   3. açılır süzgeçler (`#selects`, iki sütunlu ızgara)
 *   4. bilgi satırı: kayıt sayısı (+ `#info`) solda, sıralama sağda
 *   5. liste, sayfalama
 * Bir ekranın ihtiyacı yoksa o satır hiç çizilmez; yeri değişmez.
 *
 * Sıralama burada uygulanır: ilk seçenek verinin geldiği sıradır (`compare` yok), diğerleri
 * istemcide karşılaştırır. Seçim `sortId` ile cihazda saklanır.
 */
import { computed, ref, watch } from "vue";

export interface ListFilter {
  key: string;
  label: string;
  count?: number;
}
export interface ListSort<T> {
  key: string;
  label: string;
  /** Verilmezse liste geldiği sırada kalır (ekranın varsayılan sırası). */
  compare?: (a: T, b: T) => number;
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
    /** Sıralama seçenekleri; ilki varsayılandır. Verilmezse sıralama seçimi çizilmez. */
    sorts?: ListSort<T>[];
    /** Sıralama seçiminin cihazda saklandığı ad (ekran başına bir tane). */
    sortId?: string;
    /** Sayının yanındaki ad: "58 kategori". Verilmezse bilgi satırında sayı yazılmaz. */
    noun?: string;
  }>(),
  { selectedKey: null, searchPlaceholder: "", filters: () => [], pageSize: 15, rowClass: undefined,
    sorts: () => [], sortId: "", noun: "" },
);
const search = defineModel<string>("search", { default: "" });
const filter = defineModel<string>("filter", { default: "" });
const emit = defineEmits<{ select: [item: T] }>();

const searchInput = ref<HTMLElement | null>(null);
defineExpose({ focusSearch: () => searchInput.value?.focus() });

const sortStore = computed(() => (props.sortId ? `list-sort:${props.sortId}` : ""));
const sort = ref("");
watch(sortStore, (name) => { sort.value = name ? localStorage.getItem(name) ?? "" : ""; }, { immediate: true });
const activeSort = computed(() => props.sorts.find((item) => item.key === sort.value) ?? props.sorts[0]);
function pickSort(event: Event) {
  const key = (event as CustomEvent<{ value?: string } | null>).detail?.value;
  if (!key || !props.sorts.some((item) => item.key === key)) return;
  sort.value = key;
  if (sortStore.value) localStorage.setItem(sortStore.value, key);
}
const rows = computed(() => {
  const compare = activeSort.value?.compare;
  return compare ? [...props.items].sort(compare) : props.items;
});

const page = ref(1);
let located: unknown = null;
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / props.pageSize)));
const pageItems = computed(() => rows.value.slice((page.value - 1) * props.pageSize, page.value * props.pageSize));
watch(pageCount, (count) => { if (page.value > count) page.value = 1; });
// Arama ve filtre değişince ilk sayfaya dönülür; seçim değişince seçili kaydın sayfasına geçilir.
watch([search, filter, sort], () => { page.value = 1; });
watch(
  () => [props.selectedKey, props.items.length] as const,
  ([key], previous) => {
    if (key === null || key === undefined) return;
    // Seçim aynıyken liste yalnızca yenilendiyse kullanıcının açtığı sayfa korunur; seçili kaydın
    // sayfasına ancak seçim değiştiğinde ya da kayıt ilk kez bulunduğunda gidilir.
    if (previous && previous[0] === key && located === key) return;
    const index = rows.value.findIndex((item) => props.itemKey(item) === key);
    if (index >= 0) { page.value = Math.floor(index / props.pageSize) + 1; located = key; }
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

    <div v-if="$slots.selects" class="lp-selects"><slot name="selects" /></div>

    <div v-if="noun || $slots.info || sorts.length > 1" class="lp-info">
      <span class="lp-info-text">
        <b v-if="noun">{{ items.length.toLocaleString("tr-TR") }} {{ noun }}</b>
        <slot name="info" />
      </span>
      <label v-if="sorts.length > 1" class="lp-sort">
        <span>Sırala</span>
        <bl-select size="small" :value="activeSort?.key" @bl-select="pickSort">
          <bl-select-option v-for="item in sorts" :key="item.key" :value="item.key">{{ item.label }}</bl-select-option>
        </bl-select>
      </label>
    </div>

    <slot name="summary" />

    <div class="lp-rows om-scroll">
      <slot name="body">
        <bl-table v-if="rows.length" class="dense lp-table">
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
.lp-selects {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--bl-size-3xs);
  padding: 0 var(--bl-size-xs) var(--bl-size-2xs);
}
/* Tek kalan süzgeç satırı doldurur; yarım genişlikte boşluk bırakmaz. */
.lp-selects > :deep(:last-child:nth-child(odd)) { grid-column: 1 / -1; }
.lp-info {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--bl-size-2xs);
  min-height: var(--bl-size-2xl);
  padding: 0 var(--bl-size-xs) var(--bl-size-2xs);
  font: var(--bl-font-body-text-3);
  color: var(--bl-color-neutral-dark);
}
.lp-info-text {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bl-size-3xs) var(--bl-size-2xs);
  min-width: 0;
}
.lp-info-text b { font: var(--bl-font-title-4-medium); color: var(--bl-color-neutral-darkest); }
.lp-sort { display: flex; align-items: center; gap: var(--bl-size-2xs); flex: none; }
.lp-sort bl-select { width: 11.5rem; }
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
