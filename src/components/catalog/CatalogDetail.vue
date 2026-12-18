<script setup lang="ts">
/**
 * Katalog sayfası iyileştirme paneli — kategori · marka · içerik (Faz İ2).
 *
 * `StorePageModal`in gövdesi buraya taşındı: aynı iş artık modalda değil kendi ekranında,
 * ürün detayıyla aynı ağırlıkta. Modal kaldırıldı — iki yerde çizilseydi biri sapardı.
 *
 * **Neden fark gösterimi burada ürününkinden daha önemli.** Ürün meta'sında model bir ürünü
 * anlatıyor ve teknik tabloda her sayı kaynağa karşı doğrulanıyor. Burada doğrulanacak
 * kaynak yok: kategori tanıtım metnini karşılaştıracağımız bir şey mağazada zaten yok —
 * üretmemizin sebebi o. Kalan tek güvence operatörün okuması, o yüzden mağazadaki hâl ile
 * taslak yan yana duruyor ve gönderim ayrı bir adım.
 *
 * **Üretim neye dayandı?** Panel bunu da gösteriyor (`queries`): operatör "bu metin nereden
 * çıktı" diye sorabilmeli. Sorgu listesi boşsa üretim zayıf bağlamla çalışmıştır ve panel
 * bunu söylüyor — sessizce zayıf metin üretmek, üretmemekten kötü.
 */
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "../../api";
import { useStore } from "../../store";
import { generateCatalogDraft } from "../../teamGemini";
import { TeamStorePageWriteUnconfirmed, writeTeamIdeasoftPage } from "../../teamIdeasoft";
import {
  acceptTeamStorePageConflict, checkStorePageDraft, discardLocalTeamPageDraft, editLocalTeamPageDraft,
  flushTeamStorePages, inspectTeamStorePageConflict, matchesLocalTeamPageBase, queueTeamPageDraft, readLocalTeamPageDraft,
  recordTeamStorePage, teamStorePageConflictHistory, teamStorePageScope, type LocalStorePageDraft, type TeamStorePageWriteTarget,
} from "../../teamStorePages";
import type { StorePageDetail } from "../../types";
import { TIP_AD, tanitimMetniVar } from "../../catalog";
import Icon from "../Icon.vue";
import ModalShell from "../ModalShell.vue";
import SeoCard from "../SeoCard.vue";
import SeoConflictModal from "../SeoConflictModal.vue";

const props = defineProps<{ kind: string }>();
const store = useStore();

const veri = computed(() => store.storePage);
const sharedSelection = computed(() => {
  const page = veri.value;
  return page?.team_scope === teamStorePageScope() && page.kind === props.kind
    ? `${page.team_scope}:${page.kind}:${page.remote_id}` : null;
});
const uretiliyor = ref(false);
const gonderiliyor = ref(false);
const kaydediliyor = ref(false);
const yayimOnayi = ref(false);
const yayimlaniyor = ref(false);
watch([() => veri.value?.remote_id, teamStorePageScope], () => { yayimOnayi.value = false; });

async function writeSharedPage(target: TeamStorePageWriteTarget, page: StorePageDetail, operation: "page_publish" | "page_push") {
  if (page.revision == null) throw new Error("Ortak sayfanın sürümünü yenileyin.");
  const result = await writeTeamIdeasoftPage(target, { operation, kind: page.kind, id: page.remote_id, revision: page.revision });
  const confirmed = { ...page, ...result.facts, team_pending: false };
  if (result.recorded) return { page: confirmed, updated: result.updated };
  if (!result.receipt) throw new TeamStorePageWriteUnconfirmed("Mağaza işlemi doğrulandı. Ortak durumu görmek için mağaza envanterini yenileyin.");
  const saved = await recordTeamStorePage(target, confirmed, result.facts, result.receipt).catch(() => {
    throw new TeamStorePageWriteUnconfirmed("Mağaza işlemi doğrulandı. Ortak durum kaydedilemedi, mağaza envanterini yenileyin.");
  });
  return { page: saved, updated: result.updated };
}

function updateSharedPage(original: StorePageDetail, saved: StorePageDetail) {
  if (veri.value === original) store.patchStorePage(saved);
  if (original.team_scope === teamStorePageScope()) {
    void flushTeamStorePages().then(() => {
      if (original.team_scope === teamStorePageScope()) return store.loadStorePages(original.kind);
    }).catch(console.warn);
  }
}

async function yayimla() {
  const page = veri.value;
  if (!page || page.status !== 0 || writing.value || hasDraftConflict.value || localDraft.value) return;
  yayimlaniyor.value = true;
  try {
    const target = await checkStorePageDraft(page);
    if (veri.value !== page || (target && target.key !== teamStorePageScope())) return;
    if (target) {
      const result = await writeSharedPage(target, page, "page_publish");
      updateSharedPage(page, result.page);
      store.toast(result.page.team_pending ? "Mağaza yayını doğrulandı. Ortak kayıt eşitleme kuyruğunda."
        : result.updated ? "Kayıt mağazada yayımlandı." : "Kayıt mağazada zaten yayında.", "ok");
    } else {
      await api.publishStorePage(page.kind, page.remote_id);
      if (veri.value === page) store.patchStorePage({ ...page, status: 1 });
      store.toast("Kayıt mağazada yayımlandı.", "ok");
    }
    yayimOnayi.value = false;
  } catch (error) {
    store.toast(String(error), "error");
  } finally {
    yayimlaniyor.value = false;
  }
}

// Düzenlenebilir taslak alanları — operatör metni değiştirebilmeli.
const tBaslik = ref("");
const tAciklama = ref("");
const tKelime = ref("");
const tMetin = ref("");
const draftChangedElsewhere = ref(false);
const localLoading = ref(false);
const localDiscarding = ref(false);
const inputValues = () => ({
  draft_page_title: tBaslik.value, draft_meta_description: tAciklama.value,
  draft_target_keyword: tKelime.value, draft_showcase: tMetin.value,
});
type LocalReview = {
  selection: string; draft: LocalStorePageDraft; requested: ReturnType<typeof inputValues>; writes: Promise<boolean>;
};
const localReview = shallowRef<LocalReview | null>(null);
const localDraft = computed(() => localReview.value?.selection === sharedSelection.value ? localReview.value.draft : null);
const writing = computed(() => uretiliyor.value || gonderiliyor.value || yayimlaniyor.value || kaydediliyor.value
  || localLoading.value || localDiscarding.value);
const hasDraftConflict = computed(() => Boolean(veri.value?.team_draft_conflict || draftChangedElsewhere.value ||
  (veri.value && localDraft.value && !matchesLocalTeamPageBase(veri.value, localDraft.value))));
watch([hasDraftConflict, localDraft], ([blocked, local]) => { if (blocked || local) yayimOnayi.value = false; });

/** Ürün kuralıyla aynı sınırlar (`validation::TITLE_MAX` / `DESC_MAX`). */
const BASLIK_MAX = 60;
const ACIKLAMA_MAX = 155;

const metinAlaniVar = computed(() => tanitimMetniVar(props.kind));

const draftFields = [
  { key: "draft_page_title", label: "Sayfa başlığı", input: tBaslik },
  { key: "draft_meta_description", label: "Meta açıklama", input: tAciklama },
  { key: "draft_target_keyword", label: "Hedef kelime", input: tKelime },
  { key: "draft_showcase", label: "Tanıtım metni", input: tMetin },
] as const;
const conflictFields = computed(() => draftFields.filter(({ key }) => key !== "draft_showcase" || metinAlaniVar.value)
  .map(({ key, label }) => ({ key, label, value: (version: StorePageDetail) => version[key] })));
let draftBase: StorePageDetail | null = null;

function samePage(a: StorePageDetail, b?: StorePageDetail | null) {
  return Boolean(b && a.kind === b.kind && a.remote_id === b.remote_id && a.team_scope === b.team_scope);
}

function draftEdits(base: StorePageDetail) {
  return Object.fromEntries(draftFields.filter(({ key, input }) => input.value !== (base[key] ?? ""))
    .map(({ key, input }) => [key, input.value]));
}

type ConflictMode = "review" | "history";
const conflictModal = shallowRef<{ mode: ConflictMode; page: StorePageDetail } | null>(null);
const conflictHistory = shallowRef<Awaited<ReturnType<typeof teamStorePageConflictHistory>>>([]);
const conflictButton = ref<HTMLButtonElement | null>(null);
const historyButton = ref<HTMLButtonElement | null>(null);
let historyRequest = 0;
let localDraftRequest = 0;

watch([sharedSelection, teamStorePageScope], () => {
  conflictModal.value = null;
  conflictHistory.value = [];
  void refreshConflictHistory();
}, { immediate: true });
onBeforeUnmount(() => {
  historyRequest++;
  localDraftRequest++;
  conflictModal.value = null;
});

async function refreshConflictHistory() {
  const request = ++historyRequest;
  const page = veri.value;
  if (!sharedSelection.value || !page) return;
  try {
    const entries = await teamStorePageConflictHistory(page);
    if (request === historyRequest && sharedSelection.value && samePage(page, veri.value)) conflictHistory.value = entries;
  } catch {
    if (request === historyRequest) conflictHistory.value = [];
  }
}

function openConflictModal(mode: ConflictMode) {
  const page = veri.value;
  if (!page || !sharedSelection.value || writing.value) return;
  conflictModal.value = { mode, page };
}

async function closeConflictModal() {
  const mode = conflictModal.value?.mode;
  conflictModal.value = null;
  await nextTick();
  const trigger = mode === "history" ? historyButton.value : conflictButton.value ?? historyButton.value;
  trigger?.focus({ preventScroll: true });
}

async function loadConflict(signal: AbortSignal) {
  const pending = conflictModal.value;
  const page = veri.value;
  if (!pending || !page || !sharedSelection.value || !samePage(pending.page, page)) {
    throw new Error("Seçili sayfa değişti. Karşılaştırmayı yeniden açın.");
  }
  await localReview.value?.writes;
  if (conflictModal.value !== pending || !samePage(page, veri.value)) {
    throw new Error("Seçili sayfa değişti. Karşılaştırmayı yeniden açın.");
  }
  return inspectTeamStorePageConflict(page, draftEdits(draftBase ?? page), signal);
}

async function adoptSharedDraft(remote: StorePageDetail) {
  const modal = conflictModal.value;
  if (!modal || !sharedSelection.value || !samePage(remote, modal.page) || !samePage(remote, veri.value)) return;
  localReview.value = null;
  loadDraft(remote);
  store.patchStorePage(remote);
  await refreshConflictHistory();
  if (conflictModal.value !== modal) return;
  await closeConflictModal();
  store.toast("Ortak SEO sürümü açıldı. Bu cihazdaki düzenlemeler saklandı.", "ok");
}

const kirli = computed(
  () =>
    !!veri.value &&
    (tBaslik.value !== veri.value.draft_page_title ||
      tAciklama.value !== veri.value.draft_meta_description ||
      tKelime.value !== veri.value.draft_target_keyword ||
      tMetin.value !== veri.value.draft_showcase),
);
const taslakVar = computed(() => !!(tBaslik.value.trim() || tAciklama.value.trim() || tKelime.value.trim() || tMetin.value.trim()));

/**
 * Seçim değişince ya da kayıt tazelenince yerel alanları doldur.
 *
 * ⚠️ `remote_id` de izleniyor: yalnızca nesne kimliğine bakılsaydı aynı sayfayı yeniden
 * seçmek alanları sıfırlamazdı.
 */
function matchesDraft(d: StorePageDetail) {
  return draftFields.every(({ key, input }) => input.value === (d[key] ?? ""));
}

function loadDraft(d: StorePageDetail | null, local?: LocalStorePageDraft) {
  draftBase = d;
  const text = local?.draft ?? d;
  tBaslik.value = text?.draft_page_title ?? "";
  tAciklama.value = text?.draft_meta_description ?? "";
  tKelime.value = text?.draft_target_keyword ?? "";
  tMetin.value = text?.draft_showcase ?? "";
  draftChangedElsewhere.value = false;
}

function showLocalDraft(page: StorePageDetail, draft: LocalStorePageDraft) {
  const selection = sharedSelection.value;
  if (!selection || !samePage(page, veri.value)) return;
  loadDraft(veri.value, draft);
  localReview.value = { selection, draft, requested: inputValues(), writes: Promise.resolve(true) };
}

watch(() => store.storePage, (d) => {
  if (d && localDraft.value && draftBase && samePage(d, draftBase)) {
    draftBase = d;
    return;
  }
  if (d?.team_scope && draftBase && samePage(d, draftBase) && !matchesDraft(draftBase) && !matchesDraft(d)) {
    if (d.revision !== draftBase.revision) draftChangedElsewhere.value = true;
    return;
  }
  loadDraft(d);
}, { immediate: true });

watch(sharedSelection, async (selection) => {
  const request = ++localDraftRequest;
  localReview.value = null;
  const page = veri.value;
  localLoading.value = Boolean(selection && page);
  if (!selection || !page) return;
  try {
    const draft = await readLocalTeamPageDraft(page);
    if (draft && request === localDraftRequest && sharedSelection.value === selection) showLocalDraft(page, draft);
  } catch (error) {
    if (request === localDraftRequest && sharedSelection.value === selection) store.toast(String(error), "error");
  } finally {
    if (request === localDraftRequest) localLoading.value = false;
  }
}, { immediate: true });

watch([tBaslik, tAciklama, tKelime, tMetin], () => {
  const view = localReview.value;
  const page = veri.value;
  if (!view || view.selection !== sharedSelection.value || !page) return;
  const edits = inputValues();
  if (draftFields.every(({ key }) => view.requested[key] === edits[key])) return;
  view.requested = edits;
  const write = view.writes.then(async (previous) => {
    if (!previous) return false;
    try {
      view.draft = await editLocalTeamPageDraft(page, view.draft, edits);
      return true;
    } catch (error) {
      if (localReview.value === view) store.toast(String(error), "error");
      return false;
    }
  });
  view.writes = write;
});

async function uret() {
  const page = veri.value;
  if (!page || writing.value || hasDraftConflict.value) return;
  uretiliyor.value = true;
  try {
    if (await localReview.value?.writes === false || !samePage(page, veri.value) || hasDraftConflict.value) return;
    const result = await generateCatalogDraft(page);
    if (result.local) {
      showLocalDraft(page, result.local);
      store.toast("Taslak üretildi ve bu cihaza kaydedildi.", "ok");
    } else {
      if (samePage(page, veri.value)) {
        loadDraft(result.page);
        store.patchStorePage(result.page);
      }
      store.toast("Taslak üretildi. Göndermeden önce okuyun.", "ok");
    }
  } catch (e) {
    store.toast(String(e), "error");
  } finally {
    uretiliyor.value = false;
  }
}

async function kaydet(): Promise<boolean> {
  const page = veri.value;
  if (!page || kaydediliyor.value || hasDraftConflict.value) return false;
  kaydediliyor.value = true;
  try {
    if (page.team_scope) {
      const view = localReview.value?.selection === sharedSelection.value ? localReview.value : null;
      if (await view?.writes === false || !samePage(page, veri.value) || hasDraftConflict.value) return false;
      const saved = await queueTeamPageDraft(page, inputValues(), view?.draft);
      const updateSelected = veri.value === page;
      if (localReview.value === view) localReview.value = null;
      if (updateSelected) {
        loadDraft(saved);
        store.patchStorePage(saved);
      }
      store.toast("Taslak kaydedildi ve eşitleme kuyruğuna alındı.", "ok");
      void flushTeamStorePages().then(() => store.loadStorePages(page.kind)).catch(console.warn);
      return updateSelected;
    }
    store.patchStorePage(
      await api.saveStorePageDraft(
        props.kind,
        veri.value.remote_id,
        tBaslik.value,
        tAciklama.value,
        tKelime.value,
        tMetin.value,
      ),
    );
    store.toast("Taslak kaydedildi.", "ok");
    return true;
  } catch (e) {
    store.toast(String(e), "error");
    return false;
  } finally {
    kaydediliyor.value = false;
  }
}

async function discardDraft() {
  const page = veri.value;
  const view = localReview.value;
  if (!page || !view || !localDraft.value || writing.value) return;
  localDiscarding.value = true;
  try {
    if (await view.writes === false || localReview.value !== view) return;
    const { ask } = await import("@tauri-apps/plugin-dialog");
    if (!await ask("Bu cihazdaki taslak silinsin mi?", { title: "Yerel taslağı sil", kind: "warning" })) return;
    if (localReview.value !== view || !samePage(page, veri.value)) return;
    await discardLocalTeamPageDraft(page, view.draft);
    if (localReview.value === view) {
      localReview.value = null;
      loadDraft(veri.value);
    }
  } catch (error) {
    store.toast(String(error), "error");
  } finally {
    localDiscarding.value = false;
  }
}

/**
 * 🔴 Mağazayı değiştiren tek düğme — ve bilerek tek tek, toplu değil (kullanıcı kısıtı).
 * Kaydedilmemiş değişiklik varsa önce kaydediliyor: yoksa ekranda görünen metin ile
 * gönderilen metin farklı olur ve kullanıcı bunu fark etmez.
 */
async function gonder() {
  const page = veri.value;
  if (!page || writing.value || hasDraftConflict.value) return;
  gonderiliyor.value = true;
  try {
    if ((kirli.value || localDraft.value) && !(await kaydet())) return;
    const latest = veri.value;
    if (!latest || latest.kind !== page.kind || latest.remote_id !== page.remote_id || latest.team_scope !== page.team_scope) return;
    const target = await checkStorePageDraft(latest);
    if (veri.value !== latest || (target && target.key !== teamStorePageScope())) return;
    if (target) {
      const result = await writeSharedPage(target, latest, "page_push");
      updateSharedPage(latest, result.page);
      store.toast(result.page.team_pending ? "Mağaza işlemi doğrulandı. Ortak kayıt eşitleme kuyruğunda."
        : result.updated ? "Mağazaya gönderildi." : "Mağazadaki değerler taslakla eşleşiyor.", "ok");
    } else {
      const sent = await api.pushStorePage(latest.kind, latest.remote_id);
      if (veri.value === latest) store.patchStorePage(sent);
      store.toast("Mağazaya gönderildi.", "ok");
    }
  } catch (e) {
    store.toast(String(e), "error");
  } finally {
    gonderiliyor.value = false;
  }
}

/** Sayfanın kendisi — "gönderdiğim metin sitede nasıl göründü" tek tıkla görülebilmeli. */
const sayfaAdresi = computed(() => {
  const d = veri.value;
  const alan = store.settings?.ideasoft_domain?.trim();
  if (!d || !alan) return "";
  const yol: Record<string, string> = { category: "kategori", brand: "marka", blog: "blog/icerik" };
  const k = yol[d.kind];
  return k ? `https://${alan.replace(/^https?:\/\//, "").replace(/\/$/, "")}/${k}/${d.slug}` : "";
});

async function sayfayiAc() {
  if (!sayfaAdresi.value) return;
  try {
    await openUrl(sayfaAdresi.value);
  } catch {
    store.toast("Bağlantı açılamadı", "error");
  }
}

const sayi = (n: number) => Math.round(n).toLocaleString("tr-TR");
const tarih = (s: string) => s.replace("T", " ").slice(0, 16);
const yayinTarihi = new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short" });
</script>

<template>
  <section class="detay om-scroll">
    <div v-if="veri" class="ic">
      <div class="bas">
        <div class="bas-ad">
          <h1>{{ veri.name }}</h1>
          <a v-if="sayfaAdresi" class="ext" title="Sayfayı sitede aç" @click.prevent="sayfayiAc">
            <Icon name="external" :size="14" />
          </a>
        </div>
        <div class="bas-alt">
          <span class="yayin-durumu" :class="{ aktif: veri.status === 1 }">
            {{ veri.status === 1 ? "Yayında" : "Pasif" }}
          </span>
          <span>{{ TIP_AD[props.kind] || props.kind }}</span>
          <span class="ayrac">·</span>
          <span>/{{ veri.slug }}</span>
          <template v-if="veri.impressions > 0">
            <span class="ayrac">·</span>
            <span>{{ sayi(veri.impressions) }} gösterim · {{ sayi(veri.clicks) }} tıklama</span>
          </template>
          <template v-if="veri.pushed_at">
            <span class="ayrac">·</span>
            <span class="gonderildi">Gönderildi · {{ tarih(veri.pushed_at) }}</span>
          </template>
          <template v-if="veri.published_at">
            <span class="ayrac">·</span>
            <span class="gonderildi">GSC takibi başladı · {{ yayinTarihi.format(new Date(veri.published_at)) }}</span>
          </template>
        </div>
        <bl-button v-if="veri.status === 0" icon="upload" class="publish-action" :disabled="writing || hasDraftConflict || !!localDraft" @bl-click="yayimOnayi = true">Yayımla</bl-button>
      </div>

      <p v-if="!veri.team_draft_conflict && (veri.team_conflict || veri.team_pending)" class="sync-status" role="status">
        {{ veri.team_conflict ? "Mağaza kaydı doğrulanamadı. Mağaza envanterini yenileyin." : "Kayıt eşitleme bekliyor." }}
      </p>
      <div v-if="sharedSelection && (hasDraftConflict || conflictHistory.length)" class="conflict-toolbar">
        <p v-if="hasDraftConflict" class="conflict-note" role="status">
          <Icon name="alert" :size="14" aria-hidden="true" />
          {{ veri.team_draft_conflict ? "SEO taslağı eşitleme çakışması" : "Ortak SEO taslağı başka bir oturumda güncellendi" }}
        </p>
        <bl-button v-if="hasDraftConflict" ref="conflictButton" variant="secondary" kind="neutral" :disabled="writing" aria-haspopup="dialog" @bl-click="openConflictModal('review')">Sürümleri karşılaştır</bl-button>
        <bl-button v-if="conflictHistory.length" ref="historyButton" variant="secondary" kind="neutral" icon="clock" :disabled="writing" aria-haspopup="dialog" @bl-click="openConflictModal('history')">Saklanan düzenlemeler</bl-button>
      </div>

      <SeoCard icon="type" title="Sayfa SEO" :model="localDraft?.draft.draft_model ?? veri.draft_model" stack>
      <!-- Üretimin dayanağı. Boşsa bunu SÖYLÜYORUZ; sessizce zayıf metin üretmek,
           üretmemekten kötü. -->
      <div class="dayanak">
        <div class="d-bas">Üretim neye dayanıyor</div>
        <div v-if="veri.queries.length" class="d-sorgular">
          <span v-for="q in veri.queries.slice(0, 8)" :key="q" class="d-rozet">{{ q }}</span>
        </div>
        <div v-else class="d-uyari">
          <Icon name="alert" :size="13" />
          Bu sayfa için ölçülmüş arama verisi yok. Üretim yalnızca sayfa adına dayanır —
          önce Fırsatlar ekranından analizi çalıştırmak daha iyi bir metin verir.
        </div>
      </div>

      <div class="satir">
        <div class="sut">
          <div class="s-bas">Mağazadaki hâli</div>
          <label class="lbl">Sayfa başlığı</label>
          <div class="mevcut">{{ veri.page_title || "—" }}</div>
          <label class="lbl">Meta açıklama</label>
          <div class="mevcut">{{ veri.meta_description || "—" }}</div>
          <label class="lbl">Hedef kelime</label>
          <div class="mevcut">{{ veri.target_keyword || "—" }}</div>
          <template v-if="metinAlaniVar">
            <label class="lbl">Tanıtım metni</label>
            <div class="mevcut uzun">{{ veri.showcase_content || "— (yazılmamış)" }}</div>
          </template>
        </div>

        <div class="sut">
          <div class="s-bas">
            Taslak
          </div>
          <label class="lbl" for="catalog-page-title">
            Sayfa başlığı
            <span class="say" :class="{ asti: tBaslik.length > BASLIK_MAX }">
              {{ tBaslik.length }}/{{ BASLIK_MAX }}
            </span>
          </label>
          <bl-input id="catalog-page-title" :value="tBaslik" :readonly="writing || hasDraftConflict" @bl-input="tBaslik = $event.detail" />
          <label class="lbl" for="catalog-meta-description">
            Meta açıklama
            <span class="say" :class="{ asti: tAciklama.length > ACIKLAMA_MAX }">
              {{ tAciklama.length }}/{{ ACIKLAMA_MAX }}
            </span>
          </label>
          <bl-textarea id="catalog-meta-description" :value="tAciklama" :disabled="writing || hasDraftConflict" rows="3" expand max-rows="8" @bl-input="tAciklama = $event.detail" />
          <label class="lbl" for="catalog-target-keyword">Hedef kelime</label>
          <bl-input id="catalog-target-keyword" :value="tKelime" :readonly="writing || hasDraftConflict" @bl-input="tKelime = $event.detail" />
          <template v-if="metinAlaniVar">
            <label class="lbl" for="catalog-showcase-content">Tanıtım metni</label>
            <bl-textarea id="catalog-showcase-content" :value="tMetin" :disabled="writing || hasDraftConflict" rows="8" expand max-rows="16" @bl-input="tMetin = $event.detail" />
          </template>
          <!-- ⚠️ Blogda alan YOK; olmayan bir alanı boş kutu olarak göstermek yerine
               nedenini yazıyoruz, yoksa "neden dolduramıyorum" sorusu doğar. -->
          <p v-else class="yok">
            Blog kayıtlarında tanıtım metni alanı bulunmuyor — yazının gövdesi IdeaSoft
            panelinden düzenleniyor. Buradan yalnızca başlık ve açıklama gönderiliyor.
          </p>
        </div>
      </div>

      <!-- 🔴 Sınırı gizlemiyoruz. Bu metnin doğruluğu ürün teknik tablosu gibi
           doğrulanamıyor; okumadan göndermek riskli ve kullanıcı bunu bilmeli. -->
      <p class="uyari">
        Taslak metin <b>doğrulanmadı</b>. Sayısal iddialar engelleniyor ama diğer bilgiler
        kontrol edilemiyor — göndermeden önce okuyun.
      </p>
      <div v-if="localDraft" class="local-draft-note">
        <span role="status">Yerel taslak · Kaydettiğinizde ekiple eşitlenir</span>
        <bl-button variant="secondary" kind="neutral" :disabled="writing" @bl-click="discardDraft">Taslağı sil</bl-button>
      </div>

      <template #actions>
        <bl-button icon="ai" :disabled="writing || hasDraftConflict" @bl-click="uret" :loading="uretiliyor">{{ uretiliyor ? "Üretiliyor…" : taslakVar ? "Yeniden üret" : "Taslak üret" }}</bl-button>
        <bl-button variant="secondary" kind="neutral" :disabled="(!kirli && !localDraft) || writing || hasDraftConflict" @bl-click="kaydet">Taslağı kaydet</bl-button>
        <bl-button variant="secondary" kind="neutral" icon="upload" :disabled="!taslakVar || writing || hasDraftConflict" @bl-click="gonder">{{ gonderiliyor ? "Gönderiliyor…" : "Mağazaya gönder" }}</bl-button>
      </template>
      </SeoCard>
      <SeoConflictModal v-if="conflictModal" :name="conflictModal.page.name" :mode="conflictModal.mode" :history="conflictHistory"
        :fields="conflictFields" :load="loadConflict" :accept="acceptTeamStorePageConflict"
        @close="closeConflictModal" @accepted="adoptSharedDraft" />
      <Teleport to="body">
        <ModalShell
          :open="yayimOnayi"
          title="Mağazada yayımla"
          label="Mağazada yayımla"
          icon="upload"
          :sub="veri.name"
          :closable="!yayimlaniyor"
          @close="yayimOnayi = false"
        >
          <p class="publish-note">Kayıt, IdeaSoft’taki mevcut içeriğiyle mağazada görünür olacak.</p>
          <template #footer>
            <bl-button variant="secondary" kind="neutral" :disabled="yayimlaniyor" @bl-click="yayimOnayi = false">Vazgeç</bl-button>
            <bl-button icon="upload" :disabled="yayimlaniyor || hasDraftConflict || !!localDraft" @bl-click="yayimla" :loading="yayimlaniyor">{{ yayimlaniyor ? "Yayımlanıyor…" : "Yayımla" }}</bl-button>
          </template>
        </ModalShell>
      </Teleport>
    </div>

    <div v-else class="secim-yok">
      <div class="sy-ikon"><Icon name="fileEdit" :size="30" :stroke-width="1.6" /></div>
      <div class="sy-bas">Soldan bir sayfa seçin</div>
      <div class="sy-alt">
        Başlık, açıklama ve tanıtım metnini düzenlemek için listeden bir sayfaya tıklayın.
        Liste, Google'da en çok görünen sayfalar üstte olacak şekilde sıralı.
      </div>
    </div>
  </section>
</template>

<style scoped>
.local-draft-note {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
}
.detay {
  flex: 1;
  overflow-y: auto;
  min-width: 0;
  background: var(--c-bg);
  container-type: inline-size;
  container-name: catalog-detail;
}
.ic {
  max-width: 860px;
  margin: 0 auto;
  padding: 20px 32px 48px;
}
.bas {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.bas-ad {
  flex-basis: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
}
h1 {
  margin: 0;
  font-size: var(--bl-font-size-xl);
  font-weight: var(--bl-font-weight-bold);
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--c-text);
}
.ext {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--bl-border-radius-m);
  color: var(--c-soft);
  cursor: pointer;
}
.ext:hover {
  background: var(--c-hover);
  color: var(--accent);
}
.bas-alt {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
  flex-wrap: wrap;
}
.yayin-durumu {
  padding: 4px 8px;
  border-radius: var(--bl-border-radius-pill);
  background: var(--c-chip);
  color: var(--c-mid);
  font-weight: var(--bl-font-weight-semibold);
}
.yayin-durumu.aktif {
  background: var(--badge-ok-bg);
  color: var(--green);
}
.publish-note {
  margin: 0;
  color: var(--c-mid);
  line-height: 1.55;
}
.sync-status {
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
  margin: 12px 0;
}
.conflict-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 0;
}
.conflict-note {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0 auto 0 0;
  color: var(--warn-text);
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-medium);
}
.ayrac {
  color: var(--c-faint);
}
.gonderildi {
  color: var(--green);
  font-weight: var(--bl-font-weight-medium);
}
.dayanak {
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  padding: 12px 12px;
  margin: 16px 0 16px;
  background: var(--c-input);
}
.d-bas {
  font-size: var(--bl-font-size-xs);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--c-faint);
  margin-bottom: 8px;
}
.d-sorgular {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.d-rozet {
  padding: 2px 8px;
  border-radius: var(--bl-border-radius-pill);
  background: var(--c-chip);
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
}
.d-uyari {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: var(--bl-font-size-s);
  color: var(--warn-text);
  line-height: 1.5;
}
.satir {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
/* Ayrıntı alanı daraldığında her düzenleme sütununa yeterli yer bırak. */
@container catalog-detail (max-width: 680px) {
  .satir {
    grid-template-columns: 1fr;
  }
}
@container catalog-detail (max-width: 520px) {
  .ic { padding-inline: 20px; }
  .bas-ad h1 { min-width: 0; overflow-wrap: anywhere; }
}
.s-bas {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--bl-font-size-s);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--c-faint);
  margin-bottom: 12px;
}
.lbl {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-medium);
  color: var(--c-mid);
  margin: 12px 0 4px;
}
.say {
  font-size: var(--bl-font-size-xs);
  color: var(--c-faint);
  font-variant-numeric: tabular-nums;
}
.say.asti {
  color: var(--red);
  font-weight: var(--bl-font-weight-semibold);
}
.mevcut {
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  padding: 8px 12px;
  background: var(--c-panel);
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
  line-height: 1.5;
  min-height: 34px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.mevcut.uzun {
  max-height: 220px;
  overflow-y: auto;
}
.yok {
  margin: 12px 0 0;
  font-size: var(--bl-font-size-s);
  line-height: 1.55;
  color: var(--c-faint);
}
.uyari {
  margin: 16px 0 0;
  padding: 8px 12px;
  border: 1px solid var(--warn-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--warn-bg);
  color: var(--warn-text);
  font-size: var(--bl-font-size-s);
  line-height: 1.55;
}
.secim-yok {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--c-faint);
  padding: 40px;
}
.sy-ikon {
  width: 64px;
  height: 64px;
  border-radius: var(--bl-border-radius-l);
  background: var(--c-panel);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 20px;
}
.sy-bas {
  font-size: var(--bl-font-size-l);
  font-weight: var(--bl-font-weight-semibold);
  color: var(--c-soft);
}
.sy-alt {
  font-size: var(--bl-font-size-m);
  margin-top: 8px;
  text-align: center;
  max-width: 360px;
  line-height: 1.55;
}
</style>
