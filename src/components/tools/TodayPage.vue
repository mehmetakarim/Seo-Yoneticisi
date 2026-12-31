<script setup lang="ts">
/**
 * Bugün — sabah açan kişinin ilk gördüğü ekran (Faz K).
 *
 * Diğer dokuz ekran "nerede ne var" sorusunu cevaplıyor; burası **"bugün ne yapayım"**
 * sorusunu cevaplıyor. Yeni veri üretmiyor: beş analiz, ölçüm omurgası ve feed bayrakları
 * zaten vardı — eksik olan tek şey **seçimdi** (2.226 adaydan 10 madde).
 *
 * Tasarım kaynağı: `design/faz-k-mevcut/E-ticaret SEO yönetim aracı-handoff.zip`
 * ("Bugun Ekrani"). Ölçüler oradan birebir: madde dolgusu 14/18px, ayırıcı 1px, başlık
 * 14px/620, skor 17px/660, skor çubuğu 72×4, ilerleme çubuğu 132×6, geçiş 160ms.
 *
 * ⚠️ **Kart çerçevesi YOK.** İlk sürümde her madde ayrı bir karttı; tasarım turunda maddeler
 * tek yüzeye alınıp aralarına ince çizgi kondu — göz önce başlığı, sonra nedeni görüyor.
 *
 * 🔴 **"Yapıldı" maddeyi listeden DÜŞÜRMÜYOR** (saha geri bildirimi, 2026-08-08).
 * İlk sürümde düşürüyordu ve yerine 11. aday geliyordu: sayaç hep 10'da kalıyor, gün hiç
 * bitmiyordu — *"bu mantık ile günlük iş hiç bitmez"*. Artık madde yerinde kalıyor, üstü
 * çiziliyor ve "4 / 10 bitti" ilerlemesi sayılabiliyor.
 */
import { computed, onMounted, ref, watch } from "vue";
import { useStore } from "../../store";
import { teamTodayMode, teamTodayScope, teamTodaySync, todayLocalDay } from "../../teamToday";
import { shareKey, taskRoleLabel } from "../../todayShare";
import type { QueueItem } from "../../types";
import { BUCKET_LABEL as LABEL } from "../../buckets";
import { TOPICS, type Topic } from "../../topics";
import FocusScreen from "./FocusScreen.vue";
import Icon from "../Icon.vue";
import ModalShell from "../ModalShell.vue";

const store = useStore();
const skorAcik = ref(false);
const conflictsOpen = ref(false);
const sync = computed(() => teamTodaySync.value.scope && teamTodaySync.value.scope === teamTodayScope() ? teamTodaySync.value : null);
const canSet = computed(() => !teamTodayMode() || sync.value?.canEdit);
watch(teamTodayScope, () => { conflictsOpen.value = false; });

onMounted(() => {
  // Kuyruk mevcut önbellekten hesaplanıyor; önbellek yoksa önce onu yükle.
  if (!store.opportunity) void store.loadOpportunityCache();
  void store.loadToday();
  void store.loadTeamDoneToday();
});

// Kişiye dağıtım (Kanzo #523): ekip kipinde liste üyenin bugünkü payıdır.
const share = computed(() => store.todayShare);
/** Teklif sahibi olduğu için bu üyeye gelen müşteri işleri (Kanzo #561). */
const sahibi = computed(() => new Set(share.value?.owned ?? []));
const team = computed(() => store.teamProgress);

const q = computed(() => store.today);
const items = computed(() => q.value?.items ?? []);
const bitti = computed(() => q.value?.done_count ?? 0);

/**
 * Konular (yeniden tasarım, 30 Ara 2026). Liste eskiden tek sütunda, türler karışık akıyordu ve
 * tür yalnızca küçük bir rozetle ayırt ediliyordu; kullanıcı "kullanışlı değil" dedi. Artık işler
 * konusuna göre gruplanır, her konunun kendi rengi ve simgesi vardır ve üstteki konu düğmeleri
 * listeyi süzer. Sıra işin doğasını izler: önce bekleyen insan (satış, müşteri), sonra veri, sonra SEO.
 */
/** Seans süresi başlatırken seçilir; son seçim cihazda saklanır. */
const SURELER = [15, 25, 45];
const sure = ref(SURELER.includes(Number(localStorage.getItem("focus-minutes"))) ? Number(localStorage.getItem("focus-minutes")) : 25);
function sureSec(minutes: number) {
  sure.value = minutes;
  localStorage.setItem("focus-minutes", String(minutes));
}
/** Seans açıkken liste yerine odak ekranı gösterilir; "Listeye dön" listeyi geri getirir. */
const odakta = computed(() => !!store.session?.session_id && !store.sessionList);

const topicOf = (it: QueueItem) => TOPICS.find((topic) => topic.buckets.includes(it.bucket))?.key ?? "seo";
const activeTopic = ref<Topic | "">("");
const groups = computed(() => TOPICS.map((topic) => {
  const all = items.value.filter((it) => topicOf(it) === topic.key);
  return { ...topic, open: all.filter((it) => !it.done), done: all.filter((it) => it.done), total: all.length };
}).filter((group) => group.total));
const shownGroups = computed(() => groups.value.filter((group) => !activeTopic.value || group.key === activeTopic.value));
watch(groups, (list) => { if (activeTopic.value && !list.some((group) => group.key === activeTopic.value)) activeTopic.value = ""; });
const doneOpen = ref(false);

/** Satışta olmayan sayfa işlerinde başlık adres parçasıdır; okunur hâle getirilir. */
function baslik(it: QueueItem) {
  if (it.bucket !== "leak" || /\s/.test(it.title)) return it.title;
  const text = it.title.replace(/-/g, " ").trim();
  return text ? text.charAt(0).toLocaleUpperCase("tr") + text.slice(1) : it.title;
}
const anahtar = (it: QueueItem) => `${it.reference.kind}:${it.reference.ref}`;

/**
 * Yalnızca üzerinde işlem yapılan iş bekler. Eskiden bütün düğmeler `store.todayBusy`ye bağlıydı:
 * bir işe "Yapıldı" denince (ve dakikada bir arka plan yenilemesinde) listedeki bütün düğmeler
 * bir süre pasif kalıyordu.
 */
const bekleyen = ref(new Set<string>());
async function isle(it: QueueItem, run: () => Promise<unknown>) {
  const key = anahtar(it);
  if (bekleyen.value.has(key)) return;
  bekleyen.value = new Set(bekleyen.value).add(key);
  try {
    await run();
  } finally {
    const next = new Set(bekleyen.value);
    next.delete(key);
    bekleyen.value = next;
  }
}
const yapildi = (it: QueueItem) => isle(it, () =>
  store.completeQueueItem(it.reference.kind, it.reference.ref, sayfaIsi(it)));
/** Ürün sayfasını değiştiren işler: "Yapıldı" mağaza değişikliği sayılır ve sonucu ölçülür. */
const sayfaIsi = (it: QueueItem) => it.reference.kind === "product" && it.bucket !== "review" && it.bucket !== "no_sales";
const ertele = (it: QueueItem, until: string | null) => isle(it, () => store.dismissQueueItem(it.reference.kind, it.reference.ref, until));
const geriAl = (it: QueueItem) => isle(it, () => store.restoreQueueItem(it.reference.kind, it.reference.ref));

/** Skorun nasıl çıktığı — yol haritasının şartı: formül kullanıcıya gösterilir. */
function skorMetni(it: QueueItem): string {
  if (it.bucket === "urgent")
    return `40 (acil tabanı) + ${Math.round(it.clicks)} tıklama = ${Math.round(it.score)}`;
  if (it.bucket === "review")
    return `sabit ${Math.round(it.score)} (kayıp değil, zamanı gelmiş kontrol)`;
  if (it.bucket === "abandoned")
    return `40 (terk edilen tabanı) + sepet tutarı ÷ 2.000 TL (en çok 30) = ${Math.round(it.score)}`;
  if (it.bucket === "cost")
    return `20 (alış fiyatı tabanı) + satış geliri ÷ 10.000 TL (en çok 15) = ${Math.round(it.score)}`;
  if (it.bucket === "sold_page")
    return `25 (satan ürün tabanı) + satış geliri ÷ 10.000 TL (en çok 15) = ${Math.round(it.score)}`;
  if (it.bucket === "no_sales")
    return `15 (satmayan ürün tabanı) + tıklama ÷ 10 (en çok 20) = ${Math.round(it.score)}`;
  if (it.bucket === "content")
    return `15 (içerik fikri tabanı) + ilgili ürünlerin kârı ÷ 100 USD (en çok 20) = ${Math.round(it.score)}`;
  if (it.bucket === "contact")
    return `40 (müşteri tabanı) + ${Math.round(it.clicks)} gün gecikme = ${Math.round(it.score)}`;
  const w = it.bucket === "leverage" ? "1,0" : it.bucket === "upkeep" ? "0,8" : "0,6";
  return `${Math.round(it.clicks)} tıklama × ${w} = ${Math.round(it.score)}`;
}

const AGIRLIKLAR = [
  { kova: "Kaçak trafik", agirlik: "tıklama × 0,6", gerekce: "tıklama gerçek, ama asıl çözüm 301 ve onu uygulama yapamıyor" },
  { kova: "Acil", agirlik: "40 + tıklama", gerekce: "tıklaması düşük olsa da canlıda yanlış içerik duruyor" },
  { kova: "Satan ürün", agirlik: "25 + gelir ÷ 10.000 TL", gerekce: "ürün zaten satıyor; sayfası tamamlanırsa aynı trafik daha çok satar" },
  { kova: "Trafik var, satış yok", agirlik: "15 + tıklama ÷ 10", gerekce: "ziyaretçi geliyor ama almıyor; sorun fiyatta, stokta ya da sayfada" },
  { kova: "Terk edilen sepet", agirlik: "40 + tutar ÷ 2.000 TL", gerekce: "müşteri almaya niyetlenmiş; arama gecikirse satış soğur" },
  { kova: "Alış fiyatı", agirlik: "20 + gelir ÷ 10.000 TL", gerekce: "satış gerçekleşmiş ama kârı ölçülemiyor; hedef eksik görünür" },
  { kova: "İçerik fikri", agirlik: "15 + kâr ÷ 100 USD", gerekce: "aranıyor ama karşılayan sayfa yok; ilgili ürünler kâr getiriyorsa sayfa satışa döner" },
  { kova: "Müşteri", agirlik: "40 + gecikme günü", gerekce: "bekleyen insan bozulabilir bir iştir — sayfa bir gün beklemekle kaybetmez" },
];

/** Yarının tarihi (YYYY-AA-GG) — erteleme bu tarihe kadar. */
function yarin(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return todayLocalDay(d);
}

/** Bugünün listesindeki müşteri maddesi sayısı — üst şeritteki özet. */
const bugunMusteri = computed(() => items.value.filter((i) => i.bucket === "contact").length);

const bosKova = computed(() => (q.value?.bucket_counts ?? []).filter((b) => b.candidates === 0));
const gunFarki = computed(() => {
  const a = q.value?.analyzed_at;
  if (!a) return -1;
  return Math.round((Date.now() - new Date(a.slice(0, 10)).getTime()) / 86400000);
});

const referenceLabel = (kind: string, reference: string) =>
  items.value.find(({ reference: item }) => item.kind === kind && item.ref === reference)?.title
  ?? (kind === "contact" ? "Müşteri takibi" : reference);
</script>

<template>
  <FocusScreen v-if="odakta" />
  <div v-else class="page om-scroll">
    <div v-if="sync && (sync.pending || sync.conflicts.length)" class="queue-status" role="status">
      <Icon :name="sync.conflicts.length ? 'alert' : 'refresh'" :size="15" />
      <span v-if="sync.pending">{{ sync.pending }} iş kararı eşitleme bekliyor.</span>
      <bl-button v-if="sync.conflicts.length" variant="secondary" kind="neutral" @bl-click="conflictsOpen = true">{{ sync.conflicts.length }} çakışmayı incele</bl-button>
    </div>
    <div v-if="store.todayError" class="empty">
      <Icon name="alert" :size="24" />
      <p class="e-title">İş kuyruğu yenilenemedi</p>
      <p class="e-sub">{{ store.todayError }}</p>
      <bl-button variant="secondary" kind="neutral" @bl-click="store.loadToday()">Yeniden dene</bl-button>
    </div>
    <div v-else-if="store.todayBusy && !q" class="empty" role="status">
      <Icon name="loader" :size="20" class="spin" />
      <p class="e-title">Bugünün işleri yükleniyor…</p>
    </div>
    <!-- Analiz hiç çalışmamışsa SEO kuyruğu kurulamaz; kullanıcıyı boş listeyle baş başa
         bırakma. ⚠️ Müşteri maddeleri analizden BAĞIMSIZ (Faz C): kişi eklenmişse liste
         doludur ve bu ekran gösterilmemeli. -->
    <div v-else-if="!q?.analyzed_at && !items.length && !q?.hidden" class="empty">
      <Icon name="sun" :size="24" :stroke-width="1.9" />
      <p class="e-title">Analiz henüz çalışmadı</p>
      <p class="e-sub">
        Kuyruk, Search Console verisi ile ürün feed'inin karşılaştırılmasından çıkıyor. İlk
        analizi çalıştırdığınızda bugünün işleri burada listelenecek.
      </p>
      <bl-button variant="secondary" kind="neutral" @bl-click="store.page = 'overview'">Analizi çalıştır</bl-button>
    </div>

    <template v-else>
      <!-- Üst şerit: kaç iş, ne kadar sürer, ne kadarı bitti. -->
      <div class="strip">
        <div class="s-main">
          <div class="metrics">
            <div class="metric">
              <span class="m-val">{{ items.length }}</span>
              <span class="m-lab">{{ share ? "iş bugünkü payınız" : "iş bugün için seçildi" }}</span>
            </div>
            <span class="m-sep"></span>
            <div class="metric">
              <span class="m-val">{{ items.reduce((s, i) => s + i.minutes, 0) }}</span>
              <span class="m-lab">dakika (tahmini)</span>
            </div>
            <!-- Günün BİTEBİLDİĞİNİ gösteren tek işaret. -->
            <div v-if="items.length" class="prog">
              <span class="p-lab">{{ bitti }} / {{ items.length }} bitti</span>
              <span class="p-bar"
                ><span class="p-fill" :style="{ width: (bitti / items.length) * 100 + '%' }"></span
              ></span>
            </div>
          </div>
          <div class="meta">
            <template v-if="q?.analyzed_at">Analiz {{ gunFarki <= 0 ? "bugün" : `${gunFarki} gün önce` }} çalıştı ·</template>
            <template v-if="!share">her iş türünden önce 3 iş, kalan yer en öncelikli işlerle dolar</template>
            <template v-else-if="!share.confirmed">dağıtım okunamadı, rolünüze uyan en öncelikli işler gösteriliyor</template>
            <template v-else>
              günlük payınız {{ share.daily }} iş · rol: {{ taskRoleLabel(share.role) }}
              <template v-if="items.length < share.daily && !share.spare"> · rolünüze uyan başka iş yok, bugünlük bu kadar</template>
            </template>
            <!-- "gizli" değil "kuyruktan çıkarıldı": sayı hem kalıcı gizlenenleri hem
                 bugünlük ertelenenleri kapsıyor, ikisine birden "gizli" demek yanıltırdı. -->
            <template v-if="q && q.hidden">
              · {{ q.hidden }} madde kuyruktan çıkarıldı
              <a v-if="canSet" class="link" @click="store.restoreQueueItems()">geri getir</a>
            </template>
            <!-- Süzgeç sessiz çalışsaydı kullanıcı kovanın neden küçüldüğünü bilemezdi:
                 yaptığı iş listeden düşmüş ama sebebi görünmüyor olurdu. -->
            <!-- Müşteri özeti: liste tek, ama insan işi ayrıca söyleniyor (kullanıcı
                 kararı: "1. ve 2. maddeyi harmanlayabiliriz"). Ayrı bir LİSTE değil. -->
            <template v-if="bugunMusteri">
              ·
              <a class="link" @click="store.page = 'contacts'">
                {{ bugunMusteri }} kişiye dönülecek
              </a>
            </template>
            <template v-if="q && q.in_flight">
              ·
              <span
                class="olcum"
                :title="`Bu işler yapıldı ama sonuçları henüz görünemez: Google Search Console 90 günlük pencereye bakıyor. ${q.in_flight} iş kuyruğa geri konmuyor; 28 gün dolunca sonuç kontrolü kovasında çıkacaklar.`"
                >{{ q.in_flight }} iş ölçüm bekliyor</span
              >
            </template>
          </div>
        </div>
        <div class="s-btns">
          <!-- Seans çubuğu kabukta yaşıyor; buradaki düğme yalnızca başlatıyor. -->
          <!-- ⚠️ Kilitlenecek iş yoksa düğme PASİF: basıldığında "Seans bitti · 0 iş"
               modali çıkıyordu ve bu bir hata gibi okunuyordu (saha hatası). -->
          <div v-if="items.length && !store.session?.session_id" class="sureler" role="group" aria-label="Seans süresi">
            <button v-for="dk in SURELER" :key="dk" type="button" class="sure-sec" :class="{ secili: sure === dk }" :aria-pressed="sure === dk" @click="sureSec(dk)">{{ dk }} dk</button>
          </div>
          <bl-button v-else-if="store.session?.session_id" icon="clock" @bl-click="store.sessionList = false">Seansa dön</bl-button>
          <bl-button v-if="items.length && !store.session?.session_id" icon="clock" :disabled="!store.sessionCanStart || !canSet || store.sessionBusy" v-tip="store.sessionCanStart
              ? 'İşleri sırayla tek tek önünüze getirir ve her birine harcadığınız süreyi ölçer. Listedeki süre tahminleri bu ölçümlerle gerçek değerine yaklaşır.'
              : 'Bugünün işleri bitmiş — kilitlenecek iş kalmadı'" @bl-click="store.startSession(sure)">Odak seansı başlat</bl-button>
          <bl-button variant="secondary" kind="neutral" icon="info" @bl-click="skorAcik = true">Skor nasıl hesaplanıyor?</bl-button>
        </div>
      </div>

      <!-- Yetki yoksa "Yapıldı" düğmeleri çıkmaz; nedeni sessiz kalmasın. -->
      <p v-if="!canSet && items.length" class="salt-okur" role="status">
        <Icon name="info" :size="14" aria-hidden="true" />
        İşleri tamamlandı diye işaretlemek için bu çalışma alanında düzenleme yetkisi gerekiyor; liste şu an yalnızca görüntüleniyor.
      </p>

      <!-- Ekip takibi: kim kaç iş aldı, kaçını bitirdi. Tek kişilik ekipte gösterilmez. -->
      <section v-if="team.length > 1" class="ekip-kutu" aria-labelledby="ekip-bugun">
        <h3 id="ekip-bugun">Ekip bugün</h3>
        <div class="ekip">
          <template v-for="row in team" :key="row.id">
            <span class="ekip-ad" :class="{ ben: row.me }" :title="row.name">{{ row.name }}<template v-if="row.me"> (siz)</template></span>
            <span class="ekip-rol">{{ taskRoleLabel(row.role) }}</span>
            <span class="ekip-iz" role="img" :aria-label="`${row.assigned} işten ${row.done} tanesi bitti`">
              <span class="ekip-cubuk" :class="{ ben: row.me }" :style="{ width: `${Math.min(100, (row.done / Math.max(1, row.assigned, row.done)) * 100)}%` }"></span>
            </span>
            <span class="ekip-sayi">{{ row.done }} / {{ Math.max(row.assigned, row.done) }}</span>
          </template>
        </div>
      </section>

      <!-- Konu düğmeleri: sayıyı gösterir, tıklanınca listeyi o konuya süzer. -->
      <div v-if="groups.length > 1" class="konular" role="group" aria-label="Konuya göre süz">
        <button type="button" class="konu" :class="{ secili: !activeTopic }" :aria-pressed="!activeTopic" @click="activeTopic = ''">
          Tümü <b>{{ items.length - bitti }}</b>
        </button>
        <button v-for="group in groups" :key="group.key" type="button" class="konu" :class="[`k-${group.key}`, { secili: activeTopic === group.key }]"
          :aria-pressed="activeTopic === group.key" @click="activeTopic = activeTopic === group.key ? '' : group.key">
          <Icon :name="group.icon" :size="14" aria-hidden="true" /> {{ group.label }} <b>{{ group.open.length }}</b>
        </button>
      </div>

      <div v-if="items.length" class="gruplar">
        <section v-for="group in shownGroups" :key="group.key" class="grup" :class="`k-${group.key}`" :aria-labelledby="`grup-${group.key}`">
          <header class="grup-bas">
            <span class="grup-ikon"><Icon :name="group.icon" :size="16" aria-hidden="true" /></span>
            <div>
              <h3 :id="`grup-${group.key}`">{{ group.label }} <span class="grup-sayi">{{ group.open.length }} iş<template v-if="group.done.length"> · {{ group.done.length }} bitti</template></span></h3>
              <p>{{ group.hint }}</p>
            </div>
          </header>

          <p v-if="!group.open.length" class="grup-bos"><Icon name="check" :size="14" :stroke-width="2.4" aria-hidden="true" /> Bu konudaki işler bugün için bitti.</p>
          <article v-for="it in group.open" :key="anahtar(it)" class="is" :class="{ islemde: bekleyen.has(anahtar(it)) }">
            <div class="is-metin">
              <div class="is-ust">
                <span v-if="group.buckets.length > 1" class="tur" :class="{ acil: it.bucket === 'urgent' }">{{ LABEL[it.bucket] }}</span>
                <span class="is-baslik" :title="it.title">{{ baslik(it) }}</span>
                <span v-if="sahibi.has(shareKey(it.reference))" class="tur" v-tip="'Bu kişinin açık teklifinin sahibi sizsiniz; takip işi başkasına verilmez.'">teklif sahibi sizsiniz</span>
              </div>
              <p class="is-neden">{{ it.reason }}</p>
              <p v-for="(a, i) in it.also" :key="i" class="is-ayrica">ayrıca: {{ a }}</p>
            </div>
            <div class="is-sag">
              <!-- ⚠️ "≈" yalnızca TAHMİNDE. Ölçülmüş süre kesin yazılıyor (Faz S). -->
              <span class="sure" v-tip="`${it.minutes_measured ? 'Süre odak seanslarında ölçüldü' : 'Süre tahmini'} · öncelik puanı ${Math.round(it.score)}: ${skorMetni(it)}`">{{ it.minutes_measured ? "" : "≈" }}{{ it.minutes }} dk</span>
              <div class="is-dugme">
                <bl-button size="small" icon="external_link" @bl-click="store.openQueueItem(it.page, it.focus_id)">Aç</bl-button>
                <bl-button v-if="canSet" variant="secondary" kind="neutral" size="small" icon="check" :loading="bekleyen.has(anahtar(it))" :disabled="bekleyen.has(anahtar(it))"
                  v-tip="sayfaIsi(it)
                    ? 'Bu işi yaptım. Sonucunu ölçmeye başla — mağazada gerçekten bir değişiklik yaptıysanız işaretleyin.'
                    : 'Bu işi yaptım.'" @bl-click="yapildi(it)">Yapıldı</bl-button>
<!-- Ertele ve gizle her zaman görünür, simge olarak: üzerine gelince beliren düğmeler için
                     ayrılan yer satırın sağında boşluk bırakıyordu (kullanıcı geri bildirimi). -->
                <template v-if="canSet">
                  <bl-button class="simge" variant="tertiary" kind="neutral" size="small" icon="clock" label="Yarın tekrar göster" :disabled="bekleyen.has(anahtar(it))" v-tip="'Yarın tekrar göster'" @bl-click="ertele(it, yarin())"></bl-button>
                  <bl-button class="simge" variant="tertiary" kind="neutral" size="small" icon="eye_off" label="Bir daha gösterme" :disabled="bekleyen.has(anahtar(it))" v-tip="'Bu bir iş değil, bir daha gösterme. Veri silinmez.'" @bl-click="ertele(it, null)"></bl-button>
                </template>
              </div>
            </div>
          </article>
        </section>

        <!-- Bitenler listeden düşmez (gün bitebilsin diye) ama açık işlerin arasında da durmaz. -->
        <section v-if="bitti" class="bitenler">
          <button type="button" class="biten-bas" :aria-expanded="doneOpen" @click="doneOpen = !doneOpen">
            <Icon name="check" :size="14" :stroke-width="2.4" aria-hidden="true" /> Bugün tamamlanan {{ bitti }} iş
            <span class="biten-ok">{{ doneOpen ? "Gizle" : "Göster" }}</span>
          </button>
          <template v-if="doneOpen">
            <div v-for="it in groups.flatMap((group) => activeTopic && group.key !== activeTopic ? [] : group.done)" :key="anahtar(it)" class="biten">
              <span class="biten-nokta" :class="`k-${topicOf(it)}`" aria-hidden="true"></span>
              <span class="biten-baslik" :title="it.title">{{ baslik(it) }}</span>
              <span class="biten-tur">{{ LABEL[it.bucket] }}</span>
              <bl-button v-if="canSet" variant="tertiary" kind="neutral" size="small" :disabled="bekleyen.has(anahtar(it))" @bl-click="geriAl(it)">Geri al</bl-button>
            </div>
          </template>
        </section>
      </div>

      <div v-else-if="!store.todayBusy" class="empty">
        <Icon name="check" :size="24" :stroke-width="1.9" />
        <p class="e-title">Bugün için seçilecek iş yok</p>
        <p class="e-sub">
          Kuyruktaki işlerin hepsi kapandı. Yeni adaylar bir sonraki analizde çıkacak.
          <template v-if="q && q.hidden">
            {{ q.hidden }} madde kuyruktan çıkarılmış.
            <a v-if="canSet" class="link" @click="store.restoreQueueItems()">Geri getir</a>
          </template>
        </p>
        <bl-button variant="secondary" kind="neutral" @bl-click="store.page = 'opportunities'">Tüm fırsatlara git</bl-button>
      </div>

      <!-- Boş kovalar: sessizce yok saymak yerine NEDEN boş olduğunu söylüyoruz. -->
      <div v-if="bosKova.length" class="bos">
        <Icon name="info" :size="12" />
        <span>
          Bugün iş çıkarmayan tür:
          <b v-for="(b, i) in bosKova" :key="b.bucket">{{ i ? " · " : "" }}{{ b.label }}</b>.
        </span>
      </div>
    </template>

    <ModalShell :open="conflictsOpen" label="İş kararı çakışmaları" icon="alert"
      title="İş kararı çakışmaları" :width="560" @close="conflictsOpen = false">
      <p v-if="sync?.conflicts.length" class="mp">Ortak kaydı seçtiğinizde bu iş için cihazda bekleyen kararlar kaldırılır.</p>
      <div v-for="conflict in sync?.conflicts" :key="conflict.id" class="queue-conflict">
        <div class="conflict-copy">
          <strong>{{ referenceLabel(conflict.kind, conflict.reference) }}</strong>
          <span>{{ conflict.reason }}</span>
        </div>
        <bl-button variant="secondary" kind="neutral" @bl-click="store.resolveTodayConflict(conflict.id)">Ortak kaydı kullan</bl-button>
      </div>
      <p v-if="!sync?.conflicts.length" class="mp">Bekleyen çakışma yok.</p>
    </ModalShell>

    <!-- Skor formülü: yol haritasının şartı, kullanıcıya açıkça gösteriliyor. -->
    <ModalShell
      :open="skorAcik"
      label="Skor açıklaması"
      icon="info"
      title="Skor nasıl hesaplanıyor?"
      sub="Sıralama tek bir soruya dayanıyor"
      :width="560"
      @close="skorAcik = false"
    >
      <p class="mp">
        Her işin bir öncelik puanı var; puan, <b>o iş beklerse ne kaybedilir</b> sorusuna göre hesaplanır.
        Bekleyen insan (müşteri, terk edilen sepet) en yüksek tabanla başlar, ardından satışla doğrudan
        ilgili ürün ve veri işleri gelir.
      </p>
      <div class="tbl">
        <div v-for="a in AGIRLIKLAR" :key="a.kova" class="t-row">
          <span class="t-k">{{ a.kova }}</span>
          <span class="t-a">{{ a.agirlik }}</span>
          <span class="t-g">{{ a.gerekce }}</span>
        </div>
      </div>
      <p class="mp">
        Liste tek bir konuya saplanmasın diye <b>her iş türünden önce 3 iş</b> alınır; günlük 21 işlik
        yer dolmadıysa kalan yer puanı en yüksek işlerle tamamlanır. Tıklama oranı
        ince ayarı, bakım, içerik açığı ve sonuç kontrolü günlük işlerden çıkarıldı; analizleri SEO
        ekranlarında durmaya devam ediyor.
      </p>
      <p class="mp faint">
        Süreler odak seanslarında ölçülene kadar <b>tahmindir</b>.
      </p>
    </ModalShell>
  </div>
</template>

<style scoped>
.queue-status, .queue-conflict {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.queue-status {
  margin: 0 0 16px;
  padding: 12px 16px;
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-card);
  color: var(--c-mid);
  font-size: var(--bl-font-size-m);
}
.queue-conflict {
  justify-content: space-between;
  padding: 12px 0;
  border-bottom: 1px solid var(--c-border);
}
.conflict-copy {
  display: grid;
  overflow-wrap: anywhere;
  gap: 4px;
  font-size: var(--bl-font-size-m);
}
.conflict-copy span { color: var(--c-soft); }
.page {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px 24px 32px;
}
/* Okunur satır uzunluğu: geniş ekranda içerik ortada toplanır, satırlar 1700px'e yayılmaz. */
.page > * { max-width: 1120px; margin-inline: auto; }

/* ── Konular ─────────────────────────────────────────────────────────────── */
.sureler { display: inline-flex; border: 1px solid var(--c-border); border-radius: var(--bl-border-radius-m); overflow: hidden; }
.sure-sec { padding: 0 10px; height: 36px; border: 0; border-right: 1px solid var(--c-border); background: var(--c-card); color: var(--c-mid); font: inherit; font-size: var(--bl-font-size-s); cursor: pointer; }
.sure-sec:last-child { border-right: 0; }
.sure-sec:hover { background: var(--c-panel); }
.sure-sec.secili { background: var(--accent-tint); color: var(--c-text); font-weight: var(--bl-font-weight-semibold); }
.sure-sec:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.salt-okur { display: flex; align-items: center; gap: 8px; margin: 0 auto 12px; padding: 8px 12px; border-radius: var(--bl-border-radius-m); background: var(--c-panel); color: var(--c-mid); font-size: var(--bl-font-size-s); }
.ekip-kutu { margin-bottom: 16px; padding: 12px 16px; border: 1px solid var(--c-border); border-radius: var(--bl-border-radius-l); background: var(--c-card); }
.ekip-kutu h3 { margin: 0 0 10px; font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-semibold); color: var(--c-mid); }
.ekip { display: grid; grid-template-columns: minmax(0, max-content) max-content minmax(60px, 1fr) max-content; gap: 8px 16px; align-items: center; font-size: var(--bl-font-size-s); }
.ekip-ad { min-width: 0; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--c-mid); }
.ekip-ad.ben { color: var(--c-text); font-weight: var(--bl-font-weight-medium); }
.ekip-rol { color: var(--c-faint); }
.ekip-iz { height: 6px; border-radius: 3px; background: var(--c-chip); overflow: hidden; }
.ekip-cubuk { display: block; height: 100%; border-radius: 3px; background: color-mix(in srgb, var(--green) 55%, var(--c-chip)); }
.ekip-cubuk.ben { background: var(--green); }
.ekip-sayi { font-variant-numeric: tabular-nums; color: var(--c-text); }
.konular { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
.konu {
  display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px;
  border: 1px solid var(--c-border); border-radius: var(--bl-border-radius-pill); background: var(--c-card);
  color: var(--c-mid); font: inherit; font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-medium); cursor: pointer;
}
.konu b { font-weight: var(--bl-font-weight-semibold); font-variant-numeric: tabular-nums; color: var(--c-text); }
.konu :is(svg, bl-icon) { color: var(--konu, var(--c-mid)); }
.konu:hover { background: var(--c-hover); }
.konu:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.konu.secili { border-color: var(--konu, var(--c-text)); background: var(--konu-bg, var(--c-chip)); color: var(--konu, var(--c-text)); }
.konu.secili b { color: inherit; }
.gruplar { display: grid; gap: 16px; }
.grup { border: 1px solid var(--c-border-soft); border-radius: var(--bl-border-radius-l); background: var(--c-card); overflow: hidden; border-top: 3px solid var(--konu); }
.grup-bas { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: var(--konu-bg); }
.grup-ikon { flex: none; display: grid; place-items: center; width: 32px; height: 32px; border-radius: var(--bl-border-radius-m); background: var(--c-card); color: var(--konu); }
.grup-bas h3 { margin: 0; font-size: var(--bl-font-size-m); font-weight: var(--bl-font-weight-semibold); color: var(--konu); }
.grup-sayi { margin-left: 6px; font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-medium); color: var(--c-mid); font-variant-numeric: tabular-nums; }
.grup-bas p { margin: 2px 0 0; font-size: var(--bl-font-size-s); line-height: 1.4; color: var(--c-mid); }
.grup-bos { display: flex; align-items: center; gap: 8px; margin: 0; padding: 14px 16px; font-size: var(--bl-font-size-s); color: var(--c-mid); }
.is { display: flex; align-items: center; gap: 16px; padding: 12px 16px; border-top: 1px solid var(--c-border-soft); border-left: 3px solid transparent; transition: background 0.16s; }
.is:hover { background: var(--c-hover); border-left-color: var(--konu); }
.is.islemde { opacity: 0.6; }
.is-metin { flex: 1; min-width: 0; }
.is-ust { display: flex; align-items: center; gap: 8px; min-width: 0; }
.tur { flex: none; padding: 1px 8px; border-radius: var(--bl-border-radius-pill); background: var(--konu-bg); color: var(--konu); font-size: var(--bl-font-size-xs); font-weight: var(--bl-font-weight-semibold); white-space: nowrap; }
.tur.acil { background: var(--badge-eksik-bg); color: var(--badge-eksik-c); }
.is-baslik { min-width: 0; font-size: var(--bl-font-size-m); font-weight: var(--bl-font-weight-semibold); letter-spacing: -0.01em; line-height: 1.3; color: var(--c-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.is-neden { margin: 4px 0 0; font-size: var(--bl-font-size-s); line-height: 1.45; color: var(--c-mid); overflow-wrap: anywhere; }
.is-ayrica { margin: 2px 0 0; font-size: var(--bl-font-size-s); line-height: 1.4; color: var(--c-soft); }
.is-sag { flex: none; display: flex; align-items: center; gap: 12px; }
.sure { font-size: var(--bl-font-size-s); color: var(--c-soft); font-variant-numeric: tabular-nums; white-space: nowrap; cursor: help; }
.is-dugme { display: flex; align-items: center; gap: 8px; }
.is-dugme .simge { margin-left: -4px; }
.bitenler { border: 1px solid var(--c-border-soft); border-radius: var(--bl-border-radius-l); background: var(--c-list); overflow: hidden; }
.biten-bas { display: flex; align-items: center; gap: 8px; width: 100%; padding: 12px 16px; border: 0; background: transparent; color: var(--c-mid); font: inherit; font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-medium); cursor: pointer; text-align: left; }
.biten-bas :is(svg, bl-icon) { color: var(--badge-uygun-c); }
.biten-bas:hover { background: var(--c-hover); }
.biten-bas:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.biten-ok { margin-left: auto; color: var(--c-soft); }
.biten { display: flex; align-items: center; gap: 10px; padding: 8px 16px; border-top: 1px solid var(--c-border-soft); font-size: var(--bl-font-size-s); }
.biten-nokta { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--konu); }
.biten-baslik { flex: 1; min-width: 0; color: var(--c-soft); text-decoration: line-through; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.biten-tur { flex: none; color: var(--c-soft); }
@media (max-width: 860px) {
  .is { flex-direction: column; align-items: stretch; gap: 10px; }
  .is-sag { justify-content: space-between; }
}

/* ---- üst şerit ---- */
.strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 16px;
  padding: 16px 20px;
  margin-bottom: 16px;
  border: 1px solid var(--c-border-soft);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-list);
}
.s-main {
  flex: 1 1 360px;
  min-width: 0;
}
.metrics {
  display: flex;
  align-items: baseline;
  gap: 12px;
}
.metric {
  display: flex;
  align-items: baseline;
  gap: 4px;
}
.m-val {
  font-size: var(--bl-font-size-xl);
  font-weight: var(--bl-font-weight-semibold);
  color: var(--c-text);
  font-variant-numeric: tabular-nums;
}
.m-lab {
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
}
.m-sep {
  width: 1px;
  height: 14px;
  background: var(--c-border);
}
.prog {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
.p-lab {
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
  font-variant-numeric: tabular-nums;
}
.p-bar {
  display: block;
  width: 132px;
  height: 6px;
  border-radius: var(--bl-border-radius-s);
  background: var(--c-chip);
  overflow: hidden;
}
.p-fill {
  display: block;
  height: 100%;
  border-radius: var(--bl-border-radius-s);
  background: var(--badge-uygun-c);
  transition: width 0.16s cubic-bezier(0.32, 0.72, 0, 1);
}
.meta {
  margin-top: 4px;
  font-size: var(--bl-font-size-s);
  color: var(--c-faint);
}
.s-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
}

/* ---- kuyruk: tek yüzey, kart çerçevesi yok ---- */
.list {
  border: 1px solid var(--c-border-soft);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-card);
  overflow: hidden;
}
.item {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--c-border-soft);
  transition: background 0.16s cubic-bezier(0.32, 0.72, 0, 1);
}
.item:last-child {
  border-bottom: 0;
}
.item:hover {
  background: var(--c-hover);
}
.i-main {
  flex: 1;
  min-width: 0;
}
.i-head {
  display: flex;
  align-items: center;
  gap: 8px;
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
.i-title {
  flex: 1;
  min-width: 0;
  font-size: var(--bl-font-size-m);
  font-weight: var(--bl-font-weight-semibold);
  letter-spacing: -0.01em;
  line-height: 1.3;
  color: var(--c-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.i-why {
  margin-top: 4px;
  font-size: var(--bl-font-size-s);
  line-height: 1.45;
  color: var(--c-soft);
}
.i-also {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 4px;
  font-size: var(--bl-font-size-s);
  line-height: 1.4;
  color: var(--c-faint);
}

/* ---- eylemler ---- */
.i-act {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}
.mark {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-card);
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-medium);
  cursor: pointer;
  font-family: inherit;
}
.mark:hover {
  background: var(--c-hover);
}
/* İşaretlenmiş hâl düğme değil DURUM — tıklanacak bir şey kalmadı. */
.mark.on {
  border-color: transparent;
  background: var(--badge-uygun-bg);
  color: var(--badge-uygun-c);
  cursor: default;
}
.gec {
  display: inline-flex;
  gap: 8px;
  opacity: 0;
  transition: opacity 0.16s cubic-bezier(0.32, 0.72, 0, 1);
}
.is:hover .gec,
.item:hover .gec,
.gec:focus-within {
  opacity: 1;
}
.geri {
  font-size: var(--bl-font-size-s);
}

/* ---- skor bloğu ---- */
.i-score {
  flex: none;
  width: 96px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}
.sc-top {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.sc-val {
  font-size: var(--bl-font-size-l);
  font-weight: var(--bl-font-weight-semibold);
  color: var(--c-text);
  font-variant-numeric: tabular-nums;
  cursor: help;
}
.sc-min {
  font-size: var(--bl-font-size-s);
  color: var(--c-faint);
  font-variant-numeric: tabular-nums;
  cursor: help;
}
/* Ölçülmüş süre biraz daha belirgin: tahminle aynı görünmemeli. */
.sc-min.olculdu {
  color: var(--c-soft);
  font-weight: var(--bl-font-weight-medium);
}
.sc-bar {
  display: block;
  width: 72px;
  height: 4px;
  border-radius: var(--bl-border-radius-xs);
  background: var(--c-chip);
  overflow: hidden;
}
.sc-fill {
  display: block;
  height: 100%;
  border-radius: var(--bl-border-radius-xs);
}
.f-eksik { background: var(--badge-eksik-c); }
.f-uygun { background: var(--badge-uygun-c); }
.f-bekliyor { background: var(--badge-bekliyor-c); }
.f-hatali { background: var(--badge-hatali-c); }
.f-tamamlandi { background: var(--badge-tamamlandi-c); }

/* ---- yapıldı hâli: madde YERİNDE kalıyor, sadece soluyor ---- */
.item.done {
  background: color-mix(in srgb, var(--badge-uygun-bg) 55%, transparent);
}
.item.done .i-title {
  color: var(--c-faint);
  text-decoration: line-through;
}
.item.done .sc-val {
  color: var(--c-faint);
}
.item.done .sc-fill {
  background: var(--c-border);
}

/* ---- boş durumlar ---- */
.bos {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 16px;
  padding: 12px 12px;
  border-radius: var(--bl-border-radius-l);
  background: var(--c-list);
  border: 1px solid var(--c-border-soft);
  font-size: var(--bl-font-size-s);
  line-height: 1.55;
  color: var(--c-soft);
}
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 64px 20px 24px;
  color: var(--c-faint);
}
.e-title {
  margin: 12px 0 0;
  font-size: var(--bl-font-size-m);
  font-weight: var(--bl-font-weight-semibold);
  color: var(--c-text);
}
.e-sub {
  margin: 8px 0 0;
  max-width: 440px;
  font-size: var(--bl-font-size-s);
  line-height: 1.6;
  color: var(--c-soft);
}
.link {
  color: var(--accent);
  cursor: pointer;
  font-weight: var(--bl-font-weight-medium);
}
/* Bilgi taşıyan ama tıklanmayan metin: noktalı alt çizgi ipucu olduğunu söylüyor. */
.olcum {
  border-bottom: 1px dotted var(--c-border);
  cursor: help;
}

/* ---- skor modali ---- */
.mp {
  margin: 0 0 12px;
  font-size: var(--bl-font-size-s);
  line-height: 1.6;
  color: var(--c-mid);
}
.mp.faint {
  margin-bottom: 0;
  font-size: var(--bl-font-size-s);
  color: var(--c-faint);
}
.tbl {
  margin-bottom: 12px;
  border: 1px solid var(--c-border-soft);
  border-radius: var(--bl-border-radius-l);
  overflow: hidden;
}
.t-row {
  display: grid;
  /* Sabit izler: her satır kendi grid'i, içeriğe bağlı iz hizayı bozar (bkz. SeoTable). */
  grid-template-columns: 118px 84px 1fr;
  gap: 12px;
  padding: 8px 12px;
  font-size: var(--bl-font-size-s);
  border-bottom: 1px solid var(--c-border-soft);
}
.t-row:last-child {
  border-bottom: 0;
}
.t-k {
  font-weight: var(--bl-font-weight-semibold);
  color: var(--c-text);
}
.t-a {
  color: var(--c-mid);
  font-variant-numeric: tabular-nums;
}
.t-g {
  color: var(--c-soft);
  line-height: 1.45;
}
</style>
