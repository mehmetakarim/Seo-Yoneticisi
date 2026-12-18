<script setup lang="ts">
/**
 * Kişi listesi (Faz C).
 *
 * ⚠️ Sıralama **sonraki adım tarihine göre** (arka uçta): liste "bugün kime dönmeliyim"
 * sorusuna göre diziliyor, alfabeye göre değil. Tarihi olmayan kişiler sona düşüyor.
 *
 * Kroma (`.list-panel`, `.search`, `.filters`) `styles.css`ten geliyor — Ürünler ekranıyla
 * ortak. Kopyalanmadı: bu projede kopyalanan geometri üç kez saptı.
 *
 * ⚠️ Satırın ortak parçaları (`.row-name`, `.row-sub`, `.empty`, seçili satır) 2026-08-14'te
 * oraya taşındı: kroma paylaşılmıştı ama satır kopyalanmıştı ve ölçünce ayrıştığı görüldü
 * (ad ağırlığı 560 iken üründe 600'dü). Burada kalan `.row` çizgili düzen — bilinçli fark.
 */
import { computed, onMounted, ref } from "vue";
import { customerTypes, type CustomerType } from "../../kobidestekSales";
import { teamUser } from "../../teamConnection";
import { useStore } from "../../store";
import ContactImportModal from "./ContactImportModal.vue";
import Icon from "../Icon.vue";
import ListPanel from "../ListPanel.vue";

const store = useStore();
const customerType = ref<CustomerType | "">("");
const visibleContacts = computed(() => {
  const selected = teamUser.value ? customerType.value : "";
  return selected
    ? store.contacts.filter((contact) => contact.sales_profile?.customer_types?.includes(selected))
    : store.contacts;
});
const panel = ref<{ focusSearch: () => void } | null>(null);

/** Kanal listesi `seo_core::contacts::CHANNELS` ile aynı sırada. */
const KANALLAR = ["mail", "telefon", "instagram", "fuar", "referans", "site müşterisi", "diğer"];
const iceAktarAcik = ref(false);
defineExpose({ focusSearch: () => panel.value?.focusSearch() });

/** bl-select seçimi: "hepsi" seçeneği boş değere çevrilir. */
const ALL = "__all";
const picked = (event: Event) => {
  const value = String((event as CustomEvent<{ value?: string } | null>).detail?.value ?? "");
  return value === ALL ? "" : value;
};
function toggleArchived(event: Event) {
  store.contactArchived = !store.contactArchived;
  (event.currentTarget as HTMLElement & { selected: boolean }).selected = store.contactArchived;
  void store.loadContacts();
}

onMounted(() => void store.loadContacts());

/** Bugün ve öncesi = dönülmesi gereken. Tarih karşılaştırması YYYY-AA-GG metniyle yeterli. */
const bugun = new Date().toISOString().slice(0, 10);
const zamaniGelmis = (d: string | null) => !!d && d.slice(0, 10) <= bugun;

const bekleyen = computed(
  () => visibleContacts.value.filter((c) => zamaniGelmis(c.next_step_at) && !c.archived).length,
);

function tarihMetni(c: { next_step_at: string | null }) {
  if (!c.next_step_at) return "";
  const gun = Math.round(
    (new Date(c.next_step_at.slice(0, 10)).getTime() - new Date(bugun).getTime()) / 86400000,
  );
  if (gun === 0) return "bugün";
  if (gun === 1) return "yarın";
  if (gun < 0) return `${-gun} gün gecikti`;
  return `${gun} gün sonra`;
}
</script>

<template>
  <ListPanel
    ref="panel"
    :items="visibleContacts"
    :item-key="(c) => c.id"
    :selected-key="store.contact?.id"
    search-placeholder="Ad, firma, telefon ara"
    :search="store.contactSearch"
    :row-class="(c) => (c.archived ? 'archived' : undefined)"
    @update:search="store.setContactSearch($event)"
    @select="(c) => store.openContact(c.id)"
  >
    <template #toolbar>
      <bl-button icon="plus" title="Yeni kişi ekle" label="Yeni kişi ekle" @bl-click="store.closeContact()" />
      <bl-button v-if="!teamUser" variant="secondary" kind="neutral" icon="upload" title="CSV'den içe aktar"
        label="CSV'den içe aktar" @bl-click="iceAktarAcik = true" />
    </template>

    <!-- ⚠️ Süzgeçler ARKA UÇTA: liste büyüdüğünde istemcide süzmek tüm kayıtları çekmeyi
         gerektirirdi. Kanal tek değerli (sütun), etiket çoklu (tablo). -->
    <template #filters>
      <bl-select v-if="teamUser" class="contact-select" size="small" :value="customerType || ALL"
        title="Müşteri türü" @bl-select="customerType = picked($event) as typeof customerType">
        <bl-select-option :value="ALL">Tüm müşteri türleri</bl-select-option>
        <bl-select-option v-for="(label, kind) in customerTypes" :key="kind" :value="kind">{{ label }}</bl-select-option>
      </bl-select>
      <bl-select class="contact-select" size="small" :value="store.contactChannel || ALL" title="Kanal"
        @bl-select="store.contactChannel = picked($event); store.loadContacts()">
        <bl-select-option :value="ALL">Kanal: hepsi</bl-select-option>
        <bl-select-option v-for="k in KANALLAR" :key="k" :value="k">{{ k }}</bl-select-option>
      </bl-select>
      <bl-select v-if="store.contactTags.length" class="contact-select" size="small" :value="store.contactTag || ALL"
        title="Etiket" @bl-select="store.contactTag = picked($event); store.loadContacts()">
        <bl-select-option :value="ALL">Etiket: hepsi</bl-select-option>
        <bl-select-option v-for="t in store.contactTags" :key="t" :value="t">{{ t }}</bl-select-option>
      </bl-select>
      <bl-tag size="small" variant="selectable" :selected="store.contactArchived" @bl-tag-click="toggleArchived">
        Arşiv dahil
      </bl-tag>
      <!-- Bilgi, filtre değil: kaç kişiye bugün dönülecek. -->
      <bl-badge v-if="bekleyen" size="small" icon="calendar" class="tone-hatali">{{ bekleyen }} bekliyor</bl-badge>
    </template>

    <template #row="{ item: c }">
      <div class="lp-name">{{ c.name }}</div>
      <div class="lp-sub">
        {{ c.company || "—" }}
        <template v-if="c.event_count"> · {{ c.event_count }} temas</template>
        <template v-if="c.tags.length"> · {{ c.tags.join(", ") }}</template>
      </div>
      <div v-if="c.archived || c.sales_profile?.customer_types?.length" class="lp-badges">
        <bl-badge v-if="c.archived" size="small" class="tone-tamamlandi">arşiv</bl-badge>
        <bl-badge v-for="kind in c.sales_profile?.customer_types ?? []" :key="kind" size="small" class="tone-bekliyor">
          {{ customerTypes[kind] }}
        </bl-badge>
      </div>
    </template>

    <template #meta="{ item: c }">
      <bl-badge v-if="c.next_step_at" size="small" :class="zamaniGelmis(c.next_step_at) ? 'tone-eksik' : 'tone-tamamlandi'"
        :title="c.next_step_note || 'Sonraki adım'">{{ tarihMetni(c) }}</bl-badge>
    </template>

    <!-- Boş liste dürüstçe ne yapılacağını söylüyor: CRM verisi sıfırdan üretiliyor. -->
    <template #empty>
      <div v-if="store.contactsBusy" role="status">Müşteriler yükleniyor…</div>
      <template v-else>
        <Icon name="users" :size="30" style="margin-bottom: 10px" />
        <div v-if="customerType || store.contactChannel || store.contactTag">Filtrelere uyan kişi yok</div>
        <div v-else-if="store.contactSearch">Aramaya uyan kişi yok</div>
        <template v-else>
          <div>Henüz kişi eklenmemiş</div>
          <p class="e-alt">
            Sağdaki formu doldurup ilk kişiyi ekleyin. Kişiye <b>sonraki adım tarihi</b>
            verdiğinizde o gün Bugün ekranındaki listede çıkar.
          </p>
        </template>
      </template>
    </template>
  </ListPanel>

  <ContactImportModal :open="iceAktarAcik" @close="iceAktarAcik = false" />
</template>

<style scoped>
.contact-select { width: 100%; }
.e-alt { margin: 8px 0 0; font: var(--bl-font-body-text-3); line-height: 1.5; }
:deep(.archived) .lp-name { color: var(--bl-color-neutral-dark); }
</style>
