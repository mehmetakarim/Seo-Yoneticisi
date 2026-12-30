<script setup lang="ts">
/**
 * Odak seansı çubuğu — üst şeridin altında, **tüm ekranlarda** (Faz S).
 *
 * ⚠️ Kabukta (App.vue) yaşıyor çünkü **iş başka ekranlarda yapılıyor**: meta üretimi Ürünler'de,
 * canonical Satışta olmayanlar'da. Seans bir ekrana bağlı olsaydı kullanıcı işi yapmak için
 * oraya geçtiği anda sayacı ve "Bitti" düğmesini kaybederdi.
 *
 * Görevler'de seansın kendi ekranı var (`FocusScreen`); orada bu çubuk gizlenir. Başka bir
 * ekrana geçildiğinde ya da listeye dönüldüğünde çubuk görünür ve "Seansa dön" ile odak
 * ekranına geri götürür.
 *
 * Ton kurumsal: puan, rozet, kutlama yok. Sayaç sakin, özet bir bilanço.
 */
import { computed, onMounted, onUnmounted } from "vue";
import { useStore } from "../store";
import { teamTodayMode, teamTodayScope, teamTodaySync, todayLocalDay } from "../teamToday";
import { BUCKET_LABEL as LABEL, BUCKET_TONE as TONE } from "../buckets";
import Icon from "./Icon.vue";

const store = useStore();
let sayac: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
  void store.loadSession();
  // Saniyede bir yalnızca GÖSTERİMİ tazeler; ölçüm arka uçtaki damgalardan çıkıyor.
  sayac = setInterval(() => store.tickSession(), 1000);
});
onUnmounted(() => {
  if (sayac) clearInterval(sayac);
});

const s = computed(() => store.session);
/** Odak ekranı görünürken çubuk aynı bilgiyi ikinci kez göstermez. */
const gizli = computed(() => store.page === "today" && !store.sessionList);
function seansaDon() {
  store.sessionList = false;
  store.page = "today";
}
const it = computed(() => s.value?.locked ?? null);
const canSet = computed(() => !teamTodayMode() || !!teamTodayScope() && teamTodaySync.value.scope === teamTodayScope() && teamTodaySync.value.canEdit);

// ♻️ Kova etiketleri `buckets.ts`te — Bugün ekranıyla ortak (iki kopya sapmaya bir adımdı).

/** Kalan süre — dolduğunda negatife düşmez, "süre doldu" hâline geçer. */
const kalanSn = computed(() => {
  if (!s.value?.session_id) return 0;
  return s.value.planned_minutes * 60 - store.sessionElapsed;
});
const sureDoldu = computed(() => kalanSn.value <= 0);
const sayacMetni = computed(() => {
  const t = Math.abs(kalanSn.value);
  const d = Math.floor(t / 60);
  const sn = t % 60;
  return `${d}:${String(sn).padStart(2, "0")}`;
});

/** Bu işte ne kadar süredir çalışılıyor — ölçülen şeyin ta kendisi. */
const isSuresi = computed(() => {
  if (!it.value) return "";
  const dk = Math.floor((Date.now() - new Date(it.value.started_at).getTime()) / 60000);
  return dk >= 1 ? `${dk} dk` : "";
});

function yarin(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return todayLocalDay(d);
}

async function ertele() {
  await store.resolveSessionItem("dismissed", yarin());
}
</script>

<template>
  <div v-if="s?.session_id && !gizli" class="bar" :class="{ bitti: sureDoldu }">
    <!-- Sayaç: sakin, tek renk, uyarı kırmızısı yok. -->
    <div class="sayac" :title="`Planlanan ${s.planned_minutes} dakika`">
      <Icon :name="sureDoldu ? 'check' : 'clock'" :size="14" />
      <span class="sn">{{ sayacMetni }}</span>
      <span v-if="sureDoldu" class="etiket">süre doldu</span>
    </div>

    <span class="ayrac"></span>

    <template v-if="it">
      <span class="badge" :class="`b-${TONE[it.bucket]}`">{{ LABEL[it.bucket] }}</span>
      <span class="baslik" :title="it.reason">{{ it.title }}</span>
      <span v-if="isSuresi" class="gecen">{{ isSuresi }}</span>

      <div class="eylem">
        <bl-button size="small" icon="external_link" @bl-click="store.openQueueItem(it.page, it.focus_id)">Aç</bl-button>
        <bl-button variant="secondary" kind="neutral" size="small" icon="check" :disabled="!canSet || store.sessionBusy" @bl-click="store.resolveSessionItem('done')">Bitti</bl-button>
        <!-- ⚠️ "Atla" YALNIZCA bu seans için: iş kuyrukta kalır, kalıcı karar yazılmaz.
             Kalıcı kararlar (Gizle / Bugünlük ertele) Bugün ekranında ve burada erteleme. -->
        <bl-button variant="secondary" kind="neutral" size="small" :disabled="store.sessionBusy" v-tip="'Bu seansta atla — iş kuyrukta kalır'" @bl-click="store.resolveSessionItem('skipped')">Atla</bl-button>
        <bl-button variant="secondary" kind="neutral" size="small" :disabled="!canSet || store.sessionBusy" v-tip="'Yarın tekrar göster'" @bl-click="ertele()">Ertele</bl-button>
      </div>
    </template>
    <span v-else class="baslik bos">Kuyrukta kilitlenecek iş kalmadı.</span>

    <div class="sag">
      <span class="ilerleme">{{ s.done_count }} bitti</span>
      <!-- Mola ÖNERİLİR, otomatik başlamaz. -->
      <span v-if="store.sessionBreakOffered" class="mola">
        {{ s.break_minutes }} dakika mola?
      </span>
      <bl-button variant="secondary" kind="neutral" size="small" icon="clock" @bl-click="seansaDon()">Seansa dön</bl-button>
      <bl-button variant="secondary" kind="neutral" size="small" :disabled="store.sessionBusy" @bl-click="store.endSession('stopped')">Seansı bitir</bl-button>
    </div>
  </div>
</template>

<style scoped>
.bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 12px;
  height: 44px;
  padding: 0 24px;
  border-bottom: 1px solid var(--c-border);
  background: var(--c-list);
  font-size: var(--bl-font-size-s);
}
/* Süre dolunca renk değil, YALNIZCA vurgu değişiyor — uyarı kırmızısı bu ekranın dili değil. */
.bar.bitti .sn {
  color: var(--c-soft);
}
.sayac {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--c-mid);
  flex: none;
}
.sn {
  font-size: var(--bl-font-size-m);
  font-weight: var(--bl-font-weight-semibold);
  color: var(--c-text);
  font-variant-numeric: tabular-nums;
}
.etiket {
  font-size: var(--bl-font-size-s);
  color: var(--c-faint);
}
.ayrac {
  width: 1px;
  height: 16px;
  background: var(--c-border);
  flex: none;
}
.badge {
  flex: none;
  padding: 2px 8px;
  border-radius: var(--bl-border-radius-pill);
  font-size: var(--bl-font-size-xs);
  font-weight: var(--bl-font-weight-semibold);
  white-space: nowrap;
}
.b-eksik { background: var(--badge-eksik-bg); color: var(--badge-eksik-c); }
.b-uygun { background: var(--badge-uygun-bg); color: var(--badge-uygun-c); }
.b-bekliyor { background: var(--badge-bekliyor-bg); color: var(--badge-bekliyor-c); }
.b-hatali { background: var(--badge-hatali-bg); color: var(--badge-hatali-c); }
.b-tamamlandi { background: var(--badge-tamamlandi-bg); color: var(--badge-tamamlandi-c); }
/* Müşteri: SEO durumu değil, insan işi — nötr yüzey onu listede ayırt ediyor. */
.b-notr { background: var(--c-chip); color: var(--c-mid); }
.baslik {
  flex: 1;
  min-width: 0;
  font-weight: var(--bl-font-weight-medium);
  color: var(--c-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.baslik.bos {
  font-weight: var(--bl-font-weight-regular);
  color: var(--c-soft);
}
.gecen {
  flex: none;
  font-size: var(--bl-font-size-s);
  color: var(--c-faint);
  font-variant-numeric: tabular-nums;
}
.eylem {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.sag {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: none;
  margin-left: auto;
}
.ilerleme {
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
  font-variant-numeric: tabular-nums;
}
.mola {
  font-size: var(--bl-font-size-s);
  color: var(--badge-uygun-c);
}
</style>
