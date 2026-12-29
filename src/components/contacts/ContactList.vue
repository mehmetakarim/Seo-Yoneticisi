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
import ListPanel, { type ListSort } from "../ListPanel.vue";
import type { Contact } from "../../types";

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

/** Tarihi olmayan kayıt her iki yönde de sona düşer. */
function byDate(a: string | null, b: string | null, direction: 1 | -1) {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  return a.localeCompare(b) * direction;
}
const sorts: ListSort<Contact>[] = [
  { key: "next", label: "Sonraki adım" },
  { key: "name", label: "Ad: A → Z", compare: (a, b) => a.name.localeCompare(b.name, "tr") },
  { key: "contact-new", label: "Son temas: yeni → eski", compare: (a, b) => byDate(a.last_contact_at, b.last_contact_at, -1) },
  { key: "contact-old", label: "Son temas: eski → yeni", compare: (a, b) => byDate(a.last_contact_at, b.last_contact_at, 1) },
];
const dayFormat = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" });
function gun(value: string | null) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? dayFormat.format(date) : "";
}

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
    :sorts="sorts"
    sort-id="contacts"
    noun="kişi"
    @update:search="store.setContactSearch($event)"
    @select="(c) => store.openContact(c.id)"
  >
    <template #toolbar>
      <bl-button icon="plus" title="Yeni kişi ekle" label="Yeni kişi ekle" @bl-click="store.closeContact()" />
      <bl-button v-if="!teamUser" variant="secondary" kind="neutral" icon="upload" title="CSV'den içe aktar"
        label="CSV'den içe aktar" @bl-click="iceAktarAcik = true" />
    </template>

    <template #filters>
      <bl-tag size="small" variant="selectable" :selected="store.contactArchived" @bl-tag-click="toggleArchived">
        Arşiv dahil
      </bl-tag>
    </template>

    <!-- ⚠️ Süzgeçler ARKA UÇTA: liste büyüdüğünde istemcide süzmek tüm kayıtları çekmeyi
         gerektirirdi. Kanal tek değerli (sütun), etiket çoklu (tablo). -->
    <template #selects>
      <bl-select size="small" :value="store.contactChannel || ALL" title="Kanal"
        @bl-select="store.contactChannel = picked($event); store.loadContacts()">
        <bl-select-option :value="ALL">Kanal: hepsi</bl-select-option>
        <bl-select-option v-for="k in KANALLAR" :key="k" :value="k">{{ k }}</bl-select-option>
      </bl-select>
      <bl-select v-if="store.contactTags.length" size="small" :value="store.contactTag || ALL"
        title="Etiket" @bl-select="store.contactTag = picked($event); store.loadContacts()">
        <bl-select-option :value="ALL">Etiket: hepsi</bl-select-option>
        <bl-select-option v-for="t in store.contactTags" :key="t" :value="t">{{ t }}</bl-select-option>
      </bl-select>
      <bl-select v-if="teamUser" size="small" :value="customerType || ALL"
        title="Müşteri türü" @bl-select="customerType = picked($event) as typeof customerType">
        <bl-select-option :value="ALL">Müşteri türü: hepsi</bl-select-option>
        <bl-select-option v-for="(label, kind) in customerTypes" :key="kind" :value="kind">{{ label }}</bl-select-option>
      </bl-select>
    </template>

    <!-- Bilgi, filtre değil: kaç kişiye bugün dönülecek. -->
    <template v-if="bekleyen" #info>
      <bl-badge size="small" icon="calendar" class="tone-hatali">{{ bekleyen }} bekliyor</bl-badge>
    </template>

    <template #row="{ item: c }">
      <div class="lp-name">{{ c.name }}</div>
      <div class="lp-sub">
        <template v-if="gun(c.last_contact_at)"><time :datetime="c.last_contact_at ?? undefined" title="Son temas">{{ gun(c.last_contact_at) }}</time> · </template>{{ c.company || "firma yok" }}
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
            verdiğinizde o gün Görevler ekranındaki listede çıkar.
          </p>
        </template>
      </template>
    </template>
  </ListPanel>

  <ContactImportModal :open="iceAktarAcik" @close="iceAktarAcik = false" />
</template>

<style scoped>
.e-alt { margin: 8px 0 0; font: var(--bl-font-body-text-3); line-height: 1.5; }
:deep(.archived) .lp-name { color: var(--bl-color-neutral-dark); }
</style>
