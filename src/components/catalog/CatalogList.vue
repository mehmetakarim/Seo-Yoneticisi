<script setup lang="ts">
/**
 * Katalog sayfa listesi — kategori · marka · içerik, **tek bileşen** (Faz İ2).
 *
 * Kroma ve satırın ortak parçaları `styles.css`ten geliyor (Ürünler ve Kişiler ile aynı).
 * Buradaki `.row` çizgili düzen: bu sayfaların görseli yok, kişi listesiyle aynı biçim.
 *
 * 🔴 **Sıralama gösterime göre, alfabeye göre değil** — arka uçta (`list_store_pages`).
 * Ölçüldü (2026-08-14): 265 marka kaydının yalnızca 54'ü Google'da görünüyor. Görünmeyen
 * bir sayfanın meta'sını düzeltmek ölçülebilir sonuç üretmiyor, o yüzden iş çıkaracak
 * olanlar üstte. Süzgeç şeridi bu farkı ayrıca söylüyor.
 */
import { computed, ref } from "vue";
import { useStore } from "../../store";
import type { StorePageFilter } from "../../store";
import type { StorePageDetail } from "../../types";
import Icon from "../Icon.vue";
import ListPanel, { type ListSort } from "../ListPanel.vue";

const props = defineProps<{ kind: string; createTitle: string }>();
const emit = defineEmits<{ create: [] }>();
const store = useStore();
const panel = ref<{ focusSearch: () => void } | null>(null);
const createButton = ref<HTMLElement | null>(null);
defineExpose({
  focusSearch: () => panel.value?.focusSearch(),
  focusCreate: () => createButton.value?.focus(),
});

/** Eksik = mağazada başlık ya da açıklama yok. Üretimin ilk hedefi bunlar. */
const eksik = (r: StorePageDetail) => !r.page_title.trim() || !r.meta_description.trim();
const gorunen = (r: StorePageDetail) => r.impressions > 0;
const taslakli = (r: StorePageDetail) => !!r.draft_page_title.trim();

const SUZGEC: { key: StorePageFilter; label: string; test?: (r: StorePageDetail) => boolean }[] = [
  { key: "hepsi", label: "Tümü" },
  { key: "eksik", label: "Eksik alan", test: eksik },
  { key: "gorunen", label: "Google'da görünen", test: gorunen },
  { key: "taslak", label: "Taslak var", test: taslakli },
];

const sayilar = computed(() => {
  const c = {} as Record<StorePageFilter, number>;
  for (const s of SUZGEC) {
    c[s.key] = s.test ? store.storePages.filter(s.test).length : store.storePages.length;
  }
  return c;
});

const satirlar = computed(() => {
  const q = store.storePageSearch.trim().toLocaleLowerCase("tr");
  const test = SUZGEC.find((s) => s.key === store.storePageFilter)?.test;
  return store.storePages.filter(
    (r) =>
      (!test || test(r)) &&
      (!q ||
        r.name.toLocaleLowerCase("tr").includes(q) ||
        r.slug.toLocaleLowerCase("tr").includes(q)),
  );
});

const ARAMA_IPUCU: Record<string, string> = {
  category: "Kategori adı ara",
  brand: "Marka adı ara",
  blog: "Yazı başlığı ara",
};

/** Binlik ayraçlı tam sayı — 1.274 gösterim "1274" diye okunmasın. */
const filtreler = computed(() => SUZGEC.map((f) => ({ key: f.key, label: f.label, count: sayilar.value[f.key] })));

const sayi = (n: number) => Math.round(n).toLocaleString("tr-TR");

const ADLAR: Record<string, string> = { category: "kategori", brand: "marka", blog: "yazı" };
const sorts: ListSort<StorePageDetail>[] = [
  { key: "impressions", label: "Gösterim: çok → az" },
  { key: "name", label: "Ad: A → Z", compare: (a, b) => a.name.localeCompare(b.name, "tr") },
  // Hiç gönderilmemiş kayıtlar sona düşer.
  { key: "pushed", label: "Gönderim: yeni → eski", compare: (a, b) => (b.pushed_at || "").localeCompare(a.pushed_at || "") },
];
const dayFormat = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" });
function gun(value: string | null | undefined) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? dayFormat.format(date) : "";
}
</script>

<template>
  <ListPanel
    ref="panel"
    v-model:search="store.storePageSearch"
    v-model:filter="store.storePageFilter"
    :items="satirlar"
    :item-key="(r) => r.remote_id"
    :selected-key="store.storePage?.remote_id"
    :search-placeholder="ARAMA_IPUCU[props.kind] || 'Ara'"
    :filters="filtreler"
    :sorts="sorts"
    :sort-id="`catalog-${props.kind}`"
    :noun="ADLAR[props.kind] || 'kayıt'"
    @select="(r) => store.selectStorePage(r.remote_id)"
  >
    <template #toolbar>
      <bl-button ref="createButton" icon="plus" :title="props.createTitle" :label="props.createTitle"
        aria-haspopup="dialog" @bl-click="emit('create')" />
    </template>

    <template #row="{ item: r }">
      <div class="lp-name">{{ r.name }}</div>
      <div class="lp-sub">
        <template v-if="gun(r.pushed_at)"><time :datetime="r.pushed_at" title="Mağazaya son gönderim">{{ gun(r.pushed_at) }}</time> · </template>/{{ r.slug }}
      </div>
      <div v-if="r.team_draft_conflict || r.status === 0 || r.draft_page_title.trim() || eksik(r)" class="lp-badges">
        <bl-badge v-if="r.team_draft_conflict" size="small" class="tone-eksik">Taslak çakışması</bl-badge>
        <bl-badge v-if="r.status === 0" size="small" class="tone-tamamlandi">Pasif</bl-badge>
        <bl-badge v-if="r.draft_page_title.trim()" size="small" class="tone-bekliyor">Taslak</bl-badge>
        <bl-badge v-if="eksik(r)" size="small" class="tone-eksik">Eksik</bl-badge>
      </div>
    </template>

    <!-- ⚠️ Gösterim yalnızca görünen sayfalarda: "0 gösterim" yazmak satırların çoğunu
         sıfırla doldurup asıl işi görünmez yapardı. -->
    <template #meta="{ item: r }">
      <span v-if="r.impressions > 0" class="lp-stack" :title="`${sayi(r.impressions)} gösterim · ${sayi(r.clicks)} tıklama`">
        <span class="lp-name">{{ sayi(r.impressions) }}</span>
        <span class="lp-sub">gösterim</span>
      </span>
    </template>

    <template #empty>
      <Icon name="check" :size="30" style="margin-bottom: 10px" />
      <div v-if="store.storePagesBusy">Yükleniyor…</div>
      <div v-else-if="store.storePages.length">Bu görünümde sayfa yok</div>
      <!-- Envanter hiç çekilmemişse liste boş olur; kullanıcı nereye gideceğini bilmeli. -->
      <div v-else>
        Sayfa envanteri boş. Ayarlar'daki <b>Bakım</b> bölümünden envanteri çekin.
      </div>
    </template>
  </ListPanel>
</template>
