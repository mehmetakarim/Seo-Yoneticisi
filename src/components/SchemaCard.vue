<script setup lang="ts">
/**
 * Schema.org `Product` JSON-LD kartı.
 *
 * ⚠️ Çıktı BİLİNÇLİ olarak store'da tutulmuyor. Meta veya teknik tablo üretimi ürünün
 * verisini değiştiriyor; önbelleğe alınmış bir kod bloğu sessizce bayatlar ve kullanıcı
 * eski hâli kopyalar. Her "Göster"/"Kopyala" arka uçtan taze çekiyor — bu bir veritabanı
 * okuması, maliyeti yok.
 */
import { ref, watch } from "vue";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { api } from "../api";
import { useStore } from "../store";
import { getTeamProductJsonld } from "../teamCatalog";
import { teamProductSeoScope } from "../teamProductSeo";
import Icon from "./Icon.vue";
import SeoCard from "./SeoCard.vue";

const store = useStore();
const code = ref("");
const busy = ref(false);
const copied = ref(false);
const error = ref("");

watch(
  [() => store.selectedSku, teamProductSeoScope],
  () => {
    code.value = "";
    copied.value = false;
    error.value = "";
  },
);

async function fetchCode(): Promise<string> {
  const detail = store.detail;
  if (!detail || detail.sku !== store.selectedSku) return "";
  const scope = teamProductSeoScope();
  const current = () => store.selectedSku === detail.sku && scope === teamProductSeoScope();
  busy.value = true;
  error.value = "";
  try {
    if (!await store.flushProductMetaEdits(detail) || !current()) return "";
    const output = detail.team_seo_scope
      ? await getTeamProductJsonld(detail.sku, detail.team_seo_scope)
      : await api.getJsonld(detail.sku);
    return current() ? output : "";
  } catch (e) {
    if (current()) error.value = String(e);
    return "";
  } finally {
    busy.value = false;
  }
}

async function toggle() {
  if (code.value) {
    code.value = "";
    return;
  }
  code.value = await fetchCode();
}

async function copy() {
  const fresh = await fetchCode();
  if (!fresh) return;
  // Görünen blok da tazeleniyor: kopyalanan ile ekrandaki aynı olmalı.
  if (code.value) code.value = fresh;
  await writeText(fresh);
  copied.value = true;
  setTimeout(() => (copied.value = false), 1600);
}
</script>

<template>
  <SeoCard
    icon="code"
    title="Schema.org (JSON-LD)"
    sub="Ürünü arama motorlarına yapılandırılmış veri olarak anlatır"
    stack
  >
    <div class="info-row">
      <span class="info">
        <Icon name="info" :size="13" />
        Yeni içerik üretmez — ad, marka, kategori, görseller ve teknik tablodan derlenir.
      </span>
      <bl-button variant="tertiary" kind="neutral" size="small" :icon="copied ? 'check' : 'copy'" :disabled="busy" @bl-click="copy">{{ copied ? "Kopyalandı" : "Kopyala" }}</bl-button>
    </div>

    <!-- Neyin DIŞARIDA olduğu, neyin içeride olduğu kadar önemli: kullanıcı fiyatı burada
         arayıp bulamayınca eksiklik sanmasın. -->
    <div class="hint">
      <Icon name="info" :size="13" />
      Fiyat ve stok bilinçli olarak yok — mağazanız bunları sayfada zaten canlı basıyor,
      buradan yazılan değer bir gün sonra yanlış olurdu.
    </div>

    <div v-if="error" class="warn" role="alert">
      <Icon name="alert" :size="14" />
      {{ error }}
    </div>

    <pre v-if="code" class="code om-scroll">{{ code }}</pre>

    <template #actions>
      <bl-button :icon="code ? 'close' : 'code'" :loading="busy" @bl-click="toggle">{{ busy ? "Hazırlanıyor…" : code ? "Gizle" : "Kodu Göster" }}</bl-button>
    </template>
  </SeoCard>
</template>

<style scoped>
.info-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.info {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
}
.code {
  max-height: 340px;
  overflow: auto;
  margin: 0;
  padding: 12px 16px;
  border: 1px solid var(--c-border-soft);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-list);
  color: var(--c-mid);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: var(--bl-font-size-s);
  line-height: 1.55;
  white-space: pre;
}
</style>
