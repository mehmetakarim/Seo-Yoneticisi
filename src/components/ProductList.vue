<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useId } from "vue";
import { useStore } from "../store";
import type { FilterKey } from "../types";
import Icon from "./Icon.vue";

const store = useStore();
const searchInput = ref<HTMLInputElement | null>(null);
const filterTrigger = ref<HTMLButtonElement | null>(null);
const filterMenu = ref<HTMLElement | null>(null);
const filterMenuId = useId();
const filtersOpen = ref(false);

defineExpose({ focusSearch: () => searchInput.value?.focus() });

const filterDefs: { key: FilterKey; label: string }[] = [
  { key: "tumu", label: "Tümü" },
  { key: "eksik", label: "Eksik" },
  { key: "hatali", label: "Hatalı" },
  { key: "bekliyor", label: "Açıklama Bekliyor" },
  { key: "uygun", label: "Uygun" },
  { key: "tamamlandi", label: "Tamamlandı" },
  { key: "degisti", label: "Feed değişti" },
];

const rows = computed(() => store.rows);
const activeFilter = computed(() => filterDefs.find(({ key }) => key === store.filter)?.label ?? "Tümü");

async function openFilters() {
  filtersOpen.value = true;
  await nextTick();
  filterMenu.value?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
}

function closeFilters(restoreFocus = false) {
  filtersOpen.value = false;
  if (restoreFocus) filterTrigger.value?.focus();
}

function chooseFilter(filter: FilterKey) {
  store.setFilter(filter);
  closeFilters(true);
}

function onOutsideInteraction(event: Event) {
  if (!filtersOpen.value || !(event.target instanceof Node)) return;
  if (!filterMenu.value?.contains(event.target) && !filterTrigger.value?.contains(event.target)) closeFilters();
}

function onFilterKey(event: KeyboardEvent) {
  const { key } = event;
  // Filtre menüsünde ürün düzenleme ve gezinme kısayollarını çalıştırma.
  if (/^[gd]$/i.test(key)) event.stopPropagation();
  if (key === "Tab") {
    closeFilters();
    return;
  }
  if (key === "Escape" && filtersOpen.value) {
    event.stopPropagation();
    event.preventDefault();
    closeFilters(true);
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
  event.stopPropagation();
  event.preventDefault();
  if (!filtersOpen.value) {
    void openFilters();
    return;
  }
  const options = Array.from(filterMenu.value?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
  if (!options.length) return;
  const current = options.findIndex((option) => option === document.activeElement);
  const step = key === "ArrowUp" ? -1 : 1;
  if (key === "Home") options[0]?.focus();
  else if (key === "End") options[options.length - 1]?.focus();
  else options[(Math.max(0, current) + step + options.length) % options.length]?.focus();
}

onMounted(() => {
  document.addEventListener("pointerdown", onOutsideInteraction);
  document.addEventListener("focusin", onOutsideInteraction);
});
onUnmounted(() => {
  document.removeEventListener("pointerdown", onOutsideInteraction);
  document.removeEventListener("focusin", onOutsideInteraction);
});

function okBadge(b: string) {
  return b === "uygun" || b === "tamamlandi";
}
</script>

<template>
  <section class="list-panel">
    <div class="search-wrap">
      <div class="product-toolbar">
        <button
          ref="filterTrigger"
          type="button"
          class="filter-trigger"
          :class="{ filtered: store.filter !== 'tumu' }"
          :aria-label="`Ürün filtreleri · ${activeFilter}`"
          :data-tip="filtersOpen ? undefined : `Filtreler · ${activeFilter}`"
          aria-haspopup="menu"
          :aria-expanded="filtersOpen"
          :aria-controls="filtersOpen ? filterMenuId : undefined"
          @click="filtersOpen ? closeFilters(true) : openFilters()"
          @keydown="onFilterKey"
        >
          <Icon name="listFilter" :size="17" aria-hidden="true" />
          <span v-if="store.filter !== 'tumu'" class="active-filter">{{ activeFilter }}</span>
        </button>
        <Transition name="product-filter-pop">
          <div
            v-if="filtersOpen"
            :id="filterMenuId"
            ref="filterMenu"
            class="filter-menu"
            role="menu"
            aria-label="Ürün filtreleri"
            @keydown="onFilterKey"
          >
            <button
              v-for="filter in filterDefs"
              :key="filter.key"
              type="button"
              class="filter-option"
              :class="{ alarm: filter.key === 'degisti' && store.filterCounts.degisti > 0 }"
              role="menuitemradio"
              tabindex="-1"
              :aria-checked="store.filter === filter.key"
              @click="chooseFilter(filter.key)"
            >
              <span>{{ filter.label }}</span>
              <span class="filter-count">{{ store.filterCounts[filter.key] }}</span>
              <Icon v-if="store.filter === filter.key" name="check" :size="14" aria-hidden="true" />
            </button>
          </div>
        </Transition>
        <div class="search">
          <Icon name="search" :size="16" class="search-icon" aria-hidden="true" />
          <input
            ref="searchInput"
            class="fx"
            :value="store.search"
            @input="store.setSearch(($event.target as HTMLInputElement).value)"
            placeholder="Ürün adı veya SKU ara"
            aria-label="Ürün adı veya SKU ara"
          />
        </div>
      </div>
    </div>

    <div class="rows om-scroll">
      <template v-if="rows.length">
        <div
          v-for="p in rows"
          :key="p.sku"
          class="row"
          :class="{ sel: p.sku === store.selectedSku }"
          @click="store.select(p.sku)"
        >
          <div class="thumb">
            <img v-if="p.img_url" :src="p.img_url" :alt="p.name" @error="($event.target as HTMLImageElement).style.display='none'" />
            <Icon v-else name="image" :size="18" :stroke-width="1.7" class="thumb-ph" />
          </div>
          <div class="row-main">
            <div class="row-name">{{ p.name }}</div>
            <div class="row-sku">{{ p.sku }}</div>
          </div>

          <span
            v-if="p.feed_changed"
            class="pill changed"
            :title="`Onaydan sonra feed verisi değişti: ${p.feed_changed}`"
          >
            <Icon name="refresh" :size="10" :stroke-width="2.6" />Değişti
          </span>
          <!-- ⚠️ "Tamamlandı" rozeti mağazaya gönderime BAKMIYOR (`overall` öyle tanımlı).
               Skor bakıyor: 85 gösteren bir ürün yerelde tamamlanmış ama Google onu hiç
               görmemiş olabilir. Ölçümde 1 ürün tam böyleydi (Faz D). -->
          <span v-else-if="p.meta_done && p.details_done" class="pill done">
            <Icon name="check" :size="11" :stroke-width="3" />Tamamlandı
          </span>
          <div v-else class="dual">
            <span class="mini" :class="{ ok: okBadge(p.meta_badge) }">
              <Icon v-if="okBadge(p.meta_badge)" name="check" :size="10" :stroke-width="3.4" />
              <span v-else class="ring"></span>
              Meta
            </span>
            <span class="mini" :class="{ ok: okBadge(p.details_badge) }">
              <Icon v-if="okBadge(p.details_badge)" name="check" :size="10" :stroke-width="3.4" />
              <span v-else class="ring"></span>
              Açıkl.
            </span>
          </div>
          <span
            v-if="p.health < 100"
            class="skor"
            :class="{ dusuk: p.health < 50 }"
            :data-tip="`SEO sağlık skoru ${p.health}/100 · eksik: ${p.health_missing.map((m) => m.label).join(', ')}`"
            >{{ p.health }}</span
          >
        </div>
      </template>
      <div v-else-if="store.loading" class="empty" role="status">Ürünler yükleniyor…</div>
      <div v-else class="empty">
        <Icon name="check" :size="30" :stroke-width="1.6" style="margin-bottom:10px" />
        <div>Bu görünümde ürün yok</div>
      </div>
    </div>

    <div class="shortcuts">
      <span><kbd>↑↓</kbd> gezin</span>
      <span><kbd>G</kbd> meta</span>
      <span><kbd>⇧G</kbd> açıklama</span>
      <span><kbd>D</kbd> tamamla</span>
      <span><kbd>⌘F</kbd> ara</span>
    </div>
  </section>
</template>

<style scoped>
/* ⚠️ Liste kroması (.list-panel/.search/.filters) `styles.css`e taşındı —
   Faz C'de kişi listesi de aynısını kullanıyor, iki kopya zamanla saparadı.
   ⚠️ Satırın ortak parçaları da (.row-name/.row-sku/.empty/.row.sel) oraya taşındı:
   ölçüldü, buradaki kopyalar kişi listesindekilerden çoktan ayrışmıştı (2026-08-14).
   Burada kalan `.row`: ürün satırı görselli yuvarlak kart — bilinçli olarak farklı. */
.product-toolbar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
}
.product-toolbar .search {
  flex: 1;
  min-width: 0;
}
.filter-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 36px;
  max-width: min(48%, 156px);
  height: 36px;
  padding: 0 9px;
  border: 1px solid var(--c-border);
  border-radius: 9px;
  background: var(--c-input);
  color: var(--c-mid);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.filter-trigger:hover,
.filter-trigger[aria-expanded="true"] {
  background: var(--c-hover);
  color: var(--c-text);
}
.filter-trigger.filtered {
  background: var(--accent-tint);
  color: var(--badge-bekliyor-c);
}
.filter-trigger :is(svg, bl-icon) {
  flex: none;
}
.active-filter {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.filter-menu {
  position: absolute;
  z-index: 5;
  top: calc(100% + 6px);
  left: 0;
  width: min(236px, 100%);
  padding: 5px;
  border: 1px solid var(--c-border-soft);
  border-radius: 11px;
  background: var(--c-card);
  box-shadow: 0 5px 18px var(--heavy-shadow);
}
.filter-option {
  display: grid;
  grid-template-columns: 1fr auto 14px;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 32px;
  padding: 5px 9px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--c-text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.filter-option:hover {
  background: var(--c-hover);
}
.filter-option[aria-checked="true"] {
  background: var(--accent-tint);
  color: var(--badge-bekliyor-c);
  font-weight: 600;
}
.filter-count {
  color: var(--c-soft);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.filter-option.alarm .filter-count {
  padding: 2px 6px;
  border-radius: 9px;
  background: var(--warn-bg);
  color: var(--warn-text);
}
.filter-option:focus-visible,
.filter-trigger:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.product-filter-pop-enter-active,
.product-filter-pop-leave-active {
  transition: opacity 140ms ease, transform 140ms var(--slide-easing);
}
.product-filter-pop-leave-active {
  pointer-events: none;
}
.product-filter-pop-enter-from,
.product-filter-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
@media (prefers-reduced-motion: reduce) {
  .product-filter-pop-enter-active,
  .product-filter-pop-leave-active {
    transition: none;
  }
}
.rows {
  flex: 1;
  overflow-y: auto;
  padding: 0 8px 12px;
  min-height: 0;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 12px;
  margin-bottom: 2px;
  border-radius: 10px;
  cursor: pointer;
}
.row:hover {
  background: var(--c-hover);
}
.thumb {
  width: 42px;
  height: 42px;
  flex: none;
  border-radius: 9px;
  background: var(--c-chip);
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(0, 0, 0, 0.04);
  overflow: hidden;
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.thumb-ph {
  color: rgba(140, 140, 150, 0.5);
}
.row-main {
  flex: 1;
  min-width: 0;
}
.pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 20px;
  font-size: 11px;
  font-weight: 600;
}
/* Sağlık skoru — `overall` rozetinin YANINDA, yerine değil. 100 ise hiç çizilmiyor:
   sorunsuz üründe sayı gürültüdür. */
.skor {
  margin-left: auto;
  padding: 1px 7px;
  border-radius: 20px;
  background: var(--c-chip);
  color: var(--c-soft);
  font-size: 10px;
  font-weight: 620;
  font-variant-numeric: tabular-nums;
  cursor: help;
}
.skor.dusuk {
  background: var(--badge-eksik-bg);
  color: var(--badge-eksik-c);
}
.pill.done {
  background: var(--badge-tamamlandi-bg);
  color: var(--badge-tamamlandi-c);
}
/* "Tamamlandı" rozetinin YERİNE geçiyor: ürün teknik olarak tamamlanmış ama içerik artık
   ürünü anlatmıyor olabilir. İkisini yan yana göstermek çelişkili bir mesaj olurdu. */
.pill.changed {
  background: var(--warn-bg);
  color: var(--warn-text);
  border: 1px solid var(--warn-border);
}
.dual {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
}
.mini {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 7px;
  border-radius: 7px;
  font-size: 10.5px;
  font-weight: 600;
  background: var(--soft-neutral-bg);
  color: var(--c-mid);
}
.mini.ok {
  background: var(--ok-soft-bg);
  color: var(--green);
}
.ring {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  border: 1.6px solid currentColor;
}
.shortcuts {
  flex: none;
  border-top: 1px solid var(--c-border-soft);
  padding: 9px 14px;
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--c-soft);
}
.shortcuts span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
kbd {
  min-width: 17px;
  height: 18px;
  padding: 0 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--c-border);
  border-bottom-width: 2px;
  border-radius: 5px;
  background: var(--c-input);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--c-mid);
}
</style>
