<script setup lang="ts">
import { computed, ref } from "vue";
import { useStore } from "../store";
import type { FilterKey, ProductRow } from "../types";
import Icon from "./Icon.vue";
import ListPanel, { type ListSort } from "./ListPanel.vue";
import Tip from "./Tip.vue";

const store = useStore();
const panel = ref<{ focusSearch: () => void } | null>(null);
defineExpose({ focusSearch: () => panel.value?.focusSearch() });

const filterDefs: { key: FilterKey; label: string }[] = [
  { key: "tumu", label: "Tümü" },
  { key: "eksik", label: "Eksik" },
  { key: "hatali", label: "Hatalı" },
  { key: "bekliyor", label: "Açıklama Bekliyor" },
  { key: "uygun", label: "Uygun" },
  { key: "tamamlandi", label: "Tamamlandı" },
  { key: "degisti", label: "Feed değişti" },
];
const filters = computed(() => filterDefs.map((f) => ({ ...f, count: store.filterCounts[f.key] })));
const filter = computed({ get: () => store.filter as string, set: (key: string) => store.setFilter(key as FilterKey) });
const search = computed({ get: () => store.search, set: (value: string) => store.setSearch(value) });

const okBadge = (b: string) => b === "uygun" || b === "tamamlandi";

const sorts: ListSort<ProductRow>[] = [
  { key: "default", label: "Katalog sırası" },
  { key: "name", label: "Ad: A → Z", compare: (a, b) => a.name.localeCompare(b.name, "tr") },
  { key: "health-low", label: "SEO skoru: düşük → yüksek", compare: (a, b) => a.health - b.health },
  { key: "health-high", label: "SEO skoru: yüksek → düşük", compare: (a, b) => b.health - a.health },
];
</script>

<template>
  <ListPanel
    ref="panel"
    v-model:search="search"
    v-model:filter="filter"
    :items="store.rows"
    :item-key="(p) => p.sku"
    :selected-key="store.selectedSku"
    search-placeholder="Ürün adı veya SKU ara"
    :filters="filters"
    :sorts="sorts"
    sort-id="products"
    noun="ürün"
    @select="(p) => store.select(p.sku)"
  >
    <template #row="{ item: p }">
      <div class="product-row">
        <div class="thumb">
          <img v-if="p.img_url" :src="p.img_url" :alt="p.name" @error="($event.target as HTMLImageElement).style.display = 'none'" />
          <Icon v-else name="image" :size="18" class="thumb-ph" />
        </div>
        <div class="product-text">
          <div class="lp-name">{{ p.name }}</div>
          <div class="lp-sub">{{ p.sku }}<template v-if="p.brand"> · {{ p.brand }}</template></div>
          <!-- Durum rozetleri adın altında: sağ sütunda dururken adı dört satıra bölüyorlardı. -->
          <div class="lp-badges">
            <bl-badge v-if="p.feed_changed" size="small" icon="change" class="tone-hatali"
              :title="`Onaydan sonra feed verisi değişti: ${p.feed_changed}`">Değişti</bl-badge>
            <!-- ⚠️ "Tamamlandı" rozeti mağazaya gönderime BAKMIYOR (`overall` öyle tanımlı).
                 Skor bakıyor: 85 gösteren bir ürün yerelde tamamlanmış ama Google onu hiç
                 görmemiş olabilir. Ölçümde 1 ürün tam böyleydi (Faz D). -->
            <bl-badge v-else-if="p.meta_done && p.details_done" size="small" icon="check" class="tone-uygun">Tamamlandı</bl-badge>
            <template v-else>
              <bl-badge size="small" :icon="okBadge(p.meta_badge) ? 'check' : undefined"
                :class="okBadge(p.meta_badge) ? 'tone-uygun' : 'tone-tamamlandi'">Meta</bl-badge>
              <bl-badge size="small" :icon="okBadge(p.details_badge) ? 'check' : undefined"
                :class="okBadge(p.details_badge) ? 'tone-uygun' : 'tone-tamamlandi'">Açıklama</bl-badge>
            </template>
          </div>
        </div>
      </div>
    </template>

    <template #meta="{ item: p }">
      <Tip placement="left"
        :text="p.health < 100 ? `SEO sağlık skoru ${p.health}/100 · eksik: ${p.health_missing.map((m) => m.label).join(', ')}` : 'SEO sağlık skoru 100/100'">
        <span class="lp-stack">
          <span class="lp-name" :class="{ low: p.health < 50 }">{{ p.health }}</span>
          <span class="lp-sub">SEO</span>
        </span>
      </Tip>
    </template>

    <template #empty>
      <div v-if="store.loading" role="status">Ürünler yükleniyor…</div>
      <template v-else>
        <Icon name="check" :size="30" style="margin-bottom: 10px" />
        <div>Bu görünümde ürün yok</div>
      </template>
    </template>

    <template #footer>
      <div class="shortcuts">
        <span><kbd>↑↓</kbd> gezin</span>
        <span><kbd>G</kbd> meta</span>
        <span><kbd>⇧G</kbd> açıklama</span>
        <span><kbd>D</kbd> tamamla</span>
        <span><kbd>⌘F</kbd> ara</span>
      </div>
    </template>
  </ListPanel>
</template>

<style scoped>
.product-row { display: flex; align-items: center; gap: var(--bl-size-2xs); min-width: 0; }
.product-text { min-width: 0; }
.product-row { align-items: flex-start; }
.lp-name.low { color: var(--red); }
.thumb {
  width: var(--bl-size-3xl);
  height: var(--bl-size-3xl);
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border: 1px solid var(--bl-color-neutral-lighter);
  border-radius: var(--bl-border-radius-m);
  background: var(--bl-color-neutral-full);
}
.thumb img { width: 100%; height: 100%; object-fit: contain; }
.thumb-ph { color: var(--bl-color-neutral-light); }
.shortcuts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bl-size-3xs) var(--bl-size-xs);
  padding: var(--bl-size-2xs) var(--bl-size-xs);
  border-top: 1px solid var(--bl-color-neutral-lighter);
  font: var(--bl-font-body-text-3);
  color: var(--bl-color-neutral-dark);
}
kbd {
  padding: 0 var(--bl-size-3xs);
  border: 1px solid var(--bl-color-neutral-lighter);
  border-radius: var(--bl-border-radius-s);
  background: var(--bl-color-neutral-lightest);
  font: inherit;
}
</style>
