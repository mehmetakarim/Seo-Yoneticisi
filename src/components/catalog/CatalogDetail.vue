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
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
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
import { descChecks, glen, titleChecks } from "../../validation";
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

// Ürün Meta SEO kartıyla aynı ölçüm: sayaç, aralık ve kontroller `validation.ts`ten gelir.
const tLen = computed(() => glen(tBaslik.value.trim()));
const dLen = computed(() => glen(tAciklama.value.trim()));
const tChecks = computed(() => titleChecks(tBaslik.value, tKelime.value));
const dChecks = computed(() => descChecks(tAciklama.value, tKelime.value));
const metinKelime = computed(() => tMetin.value.trim().split(/\s+/).filter(Boolean).length);
function barPct(len: number, max: number) {
  return Math.min(len / max, 1) * 100 + "%";
}
function lenColor(len: number, lo: number, hi: number) {
  if (len === 0) return "var(--c-faint)";
  return len >= lo && len <= hi ? "var(--green)" : "var(--red)";
}

const copied = ref<Record<string, boolean>>({});
async function copy(field: string, text: string) {
  try {
    await writeText(text || "");
    copied.value = { ...copied.value, [field]: true };
    setTimeout(() => (copied.value = { ...copied.value, [field]: false }), 1600);
  } catch {
    store.toast("Panoya kopyalanamadı", "error");
  }
}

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

/**
 * Kart rozeti: taslağın mağazadaki hâle göre nerede durduğu. Ürün kartlarındaki rozetle aynı
 * renk dili; "Mağazada" = taslak ile mağaza aynı, gönderilecek bir şey yok.
 */
function cardBadge(drafts: string[], live: string[], changed: boolean) {
  const tone = (variant: string, label: string) =>
    ({ label, style: { background: `var(--badge-${variant}-bg)`, color: `var(--badge-${variant}-c)` } });
  if (localDraft.value) return tone("bekliyor", "Yerel taslak");
  if (changed) return tone("bekliyor", "Kaydedilmedi");
  if (!drafts.some((text) => text.trim())) return tone("eksik", "Eksik");
  return drafts.every((text, index) => text.trim() === (live[index] ?? "").trim())
    ? tone("tamamlandi", "Mağazada") : tone("uygun", "Taslak");
}
const metaBadge = computed(() => {
  const page = veri.value;
  if (!page) return null;
  return cardBadge([tBaslik.value, tAciklama.value], [page.page_title, page.meta_description],
    tBaslik.value !== page.draft_page_title || tAciklama.value !== page.draft_meta_description);
});
const showcaseBadge = computed(() => {
  const page = veri.value;
  if (!page) return null;
  return cardBadge([tMetin.value], [page.showcase_content ?? ""], tMetin.value !== page.draft_showcase);
});
const same = (draft: string, live: string | null | undefined) => draft.trim() === (live ?? "").trim();

const sayi = (n: number) => Math.round(n).toLocaleString("tr-TR");
const tarih = (s: string) => s.replace("T", " ").slice(0, 16);
const yayinTarihi = new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short" });
</script>

<template>
  <section class="detay om-scroll">
    <div v-if="veri" class="ic">
      <header class="detail-header">
        <div class="prod-head">
          <div style="min-width:0">
            <div class="title-row">
              <h1>{{ veri.name }}</h1>
              <a v-if="sayfaAdresi" class="ext" title="Sayfayı sitede aç" @click.prevent="sayfayiAc">
                <Icon name="external" :size="14" />
              </a>
            </div>
            <div class="meta-line">
              <span class="yayin" :class="{ aktif: veri.status === 1 }">{{ veri.status === 1 ? "Yayında" : "Pasif" }}</span>
              <span class="sep">·</span>
              <span>{{ TIP_AD[props.kind] || props.kind }}</span>
              <span class="sep">·</span>
              <span class="slug">/{{ veri.slug }}</span>
              <template v-if="veri.impressions > 0">
                <span class="sep">·</span>
                <span>{{ sayi(veri.impressions) }} gösterim · {{ sayi(veri.clicks) }} tıklama</span>
              </template>
              <template v-if="veri.pushed_at">
                <span class="sep">·</span>
                <span class="pushed">IdeaSoft'a gönderildi · {{ tarih(veri.pushed_at) }}</span>
              </template>
              <template v-if="veri.published_at">
                <span class="sep">·</span>
                <span class="pushed">GSC takibi · {{ yayinTarihi.format(new Date(veri.published_at)) }}</span>
              </template>
            </div>
          </div>
          <bl-button v-if="veri.status === 0" variant="secondary" kind="neutral" icon="upload" :disabled="writing || hasDraftConflict || !!localDraft" @bl-click="yayimOnayi = true">Yayımla</bl-button>
        </div>

        <!-- Hedef kelime ve sayfanın tamamına uygulanan eylemler: ürün detayındaki satırla aynı yerde. -->
        <div class="keyword-row">
          <label for="catalog-target-keyword">
            <Icon name="tag" :size="14" :stroke-width="1.9" />
            Hedef Kelime
          </label>
          <bl-input id="catalog-target-keyword" class="kw-input" :value="tKelime" :readonly="writing || hasDraftConflict" placeholder="ör. 3d yazıcı" @bl-input="tKelime = $event.detail" />
          <bl-button icon="ai" :disabled="writing || hasDraftConflict" :loading="uretiliyor" title="Başlık, açıklama ve tanıtım metnini birlikte üretir" @bl-click="uret">{{ uretiliyor ? "Üretiliyor…" : "Gemini ile Üret" }}</bl-button>
          <bl-button variant="secondary" kind="neutral" :disabled="(!kirli && !localDraft) || writing || hasDraftConflict" :loading="kaydediliyor" @bl-click="kaydet">Kaydet</bl-button>
          <bl-button variant="secondary" kind="neutral" icon="upload" :disabled="!taslakVar || writing || hasDraftConflict" :loading="gonderiliyor" title="Taslağı kaydeder ve mağazaya gönderir" @bl-click="gonder">{{ gonderiliyor ? "Gönderiliyor…" : "IdeaSoft'a Gönder" }}</bl-button>
        </div>
        <p v-if="!same(tKelime, veri.target_keyword)" class="store-line">
          <span class="store-k">Mağazada</span>{{ veri.target_keyword || "boş" }}
        </p>

        <div v-if="sharedSelection && (hasDraftConflict || conflictHistory.length)" class="seo-conflict-row">
          <p v-if="hasDraftConflict" class="seo-conflict-label" role="status">
            <Icon name="alert" :size="14" aria-hidden="true" />
            {{ veri.team_draft_conflict ? "SEO taslağı eşitleme çakışması" : "Ortak SEO taslağı başka bir oturumda güncellendi" }}
          </p>
          <bl-button v-if="hasDraftConflict" ref="conflictButton" variant="secondary" kind="neutral" :disabled="writing" aria-haspopup="dialog" @bl-click="openConflictModal('review')">Sürümleri karşılaştır</bl-button>
          <bl-button v-if="conflictHistory.length" ref="historyButton" variant="secondary" kind="neutral" icon="clock" :disabled="writing" aria-haspopup="dialog" @bl-click="openConflictModal('history')">Saklanan düzenlemeler</bl-button>
        </div>
      </header>

      <p v-if="!veri.team_draft_conflict && (veri.team_conflict || veri.team_pending)" class="shared-seo-status" role="status">
        {{ veri.team_conflict ? "Mağaza kaydı doğrulanamadı. Mağaza envanterini yenileyin." : "Kayıt eşitleme bekliyor." }}
      </p>
      <div v-if="localDraft" class="local-draft-note">
        <span role="status">Yerel taslak · Kaydettiğinizde ekiple eşitlenir</span>
        <bl-button variant="tertiary" size="small" :disabled="writing" @bl-click="discardDraft">Taslağı sil</bl-button>
      </div>

      <SeoCard icon="type" title="Meta SEO" :model="localDraft?.draft.draft_model ?? veri.draft_model"
        :badge-label="metaBadge?.label" :badge-style="metaBadge?.style">
        <div class="field-head">
          <div class="field-label">Sayfa Başlığı</div>
          <bl-button variant="tertiary" kind="neutral" size="small" :icon="copied.title ? 'check' : 'copy'" @bl-click="copy('title', tBaslik)">{{ copied.title ? "Kopyalandı" : "Kopyala" }}</bl-button>
        </div>
        <bl-input id="catalog-page-title" :value="tBaslik" :readonly="writing || hasDraftConflict" placeholder="Sayfa başlığını yazın veya Gemini ile üretin" @bl-input="tBaslik = $event.detail" />
        <div class="meter">
          <div class="track"><div class="fill" :style="{ width: barPct(tLen, 60), background: lenColor(tLen, 20, 60) }"></div></div>
          <span class="len" :style="{ color: lenColor(tLen, 20, 60) }">{{ tLen }}</span>
          <span class="range">/ 20–60</span>
        </div>
        <div class="checks">
          <span v-for="(c, i) in tChecks" :key="i" class="check" :style="{ color: c.ok ? 'var(--c-mid)' : 'var(--red)' }">
            <Icon :name="c.ok ? 'check' : 'x'" :size="13" :stroke-width="2.6" :style="{ color: c.ok ? 'var(--green)' : 'var(--red)' }" />
            {{ c.label }}
          </span>
        </div>
        <p v-if="!same(tBaslik, veri.page_title)" class="store-line">
          <span class="store-k">Mağazada</span>{{ veri.page_title || "boş" }}
        </p>

        <div class="field-head mt">
          <div class="field-label">Meta Açıklama</div>
          <bl-button variant="tertiary" kind="neutral" size="small" :icon="copied.desc ? 'check' : 'copy'" @bl-click="copy('desc', tAciklama)">{{ copied.desc ? "Kopyalandı" : "Kopyala" }}</bl-button>
        </div>
        <bl-textarea id="catalog-meta-description" rows="3" :value="tAciklama" :disabled="writing || hasDraftConflict" placeholder="Meta açıklamayı yazın veya Gemini ile üretin" @bl-input="tAciklama = $event.detail" />
        <div class="meter">
          <div class="track"><div class="fill" :style="{ width: barPct(dLen, 155), background: lenColor(dLen, 50, 155) }"></div></div>
          <span class="len" :style="{ color: lenColor(dLen, 50, 155) }">{{ dLen }}</span>
          <span class="range">/ 50–155</span>
        </div>
        <div class="checks">
          <span v-for="(c, i) in dChecks" :key="i" class="check" :style="{ color: c.ok ? 'var(--c-mid)' : 'var(--red)' }">
            <Icon :name="c.ok ? 'check' : 'x'" :size="13" :stroke-width="2.6" :style="{ color: c.ok ? 'var(--green)' : 'var(--red)' }" />
            {{ c.label }}
          </span>
        </div>
        <p v-if="!same(tAciklama, veri.meta_description)" class="store-line">
          <span class="store-k">Mağazada</span>{{ veri.meta_description || "boş" }}
        </p>

        <!-- Üretimin dayanağı. Boşsa bunu SÖYLÜYORUZ; sessizce zayıf metin üretmek,
             üretmemekten kötü. -->
        <div class="field-head mt">
          <div class="field-label">Üretimin Dayandığı Aramalar</div>
        </div>
        <div v-if="veri.queries.length" class="queries">
          <span v-for="q in veri.queries.slice(0, 8)" :key="q" class="query">{{ q }}</span>
        </div>
        <p v-else class="note warn">
          <Icon name="alert" :size="13" />
          Bu sayfa için ölçülmüş arama verisi yok; üretim yalnızca sayfa adına dayanır. Önce Fırsatlar ekranından analizi çalıştırmak daha iyi bir metin verir.
        </p>

        <!-- ⚠️ Blogda alan YOK; olmayan bir alanı boş kutu olarak göstermek yerine
             nedenini yazıyoruz, yoksa "neden dolduramıyorum" sorusu doğar. -->
        <p v-if="!metinAlaniVar" class="note">
          Blog kayıtlarında tanıtım metni alanı bulunmuyor; yazının gövdesi IdeaSoft panelinden düzenlenir. Buradan yalnızca başlık ve açıklama gönderilir.
        </p>
      </SeoCard>

      <SeoCard v-if="metinAlaniVar" icon="fileText" title="Tanıtım Metni" sub="Sayfanın üstünde görünen tanıtım içeriği"
        :model="localDraft?.draft.draft_model ?? veri.draft_model"
        :badge-label="showcaseBadge?.label" :badge-style="showcaseBadge?.style">
        <div class="field-head">
          <div class="field-label">Taslak</div>
          <bl-button variant="tertiary" kind="neutral" size="small" :icon="copied.showcase ? 'check' : 'copy'" @bl-click="copy('showcase', tMetin)">{{ copied.showcase ? "Kopyalandı" : "Kopyala" }}</bl-button>
        </div>
        <bl-textarea id="catalog-showcase-content" :value="tMetin" :disabled="writing || hasDraftConflict" rows="8" expand max-rows="18" placeholder="Tanıtım metnini yazın veya Gemini ile üretin" @bl-input="tMetin = $event.detail" />
        <div class="search-foot">
          <span class="check" :style="{ color: tMetin.trim() ? 'var(--c-mid)' : 'var(--red)' }">
            <Icon :name="tMetin.trim() ? 'check' : 'x'" :size="13" :stroke-width="2.6" :style="{ color: tMetin.trim() ? 'var(--green)' : 'var(--red)' }" />
            Boş değil
          </span>
          <span class="hint">{{ metinKelime }} kelime</span>
        </div>

        <!-- Burada doğrulanacak kaynak yok; tek güvence operatörün mağazadaki hâl ile taslağı
             karşılaştırarak okuması. Uzun olduğu için kapalı gelir. -->
        <p v-if="same(tMetin, veri.showcase_content)" class="store-line">
          <span class="store-k">Mağazada</span>{{ veri.showcase_content ? "taslakla aynı" : "yazılmamış" }}
        </p>
        <details v-else class="store-block">
          <summary>Mağazadaki hâli</summary>
          <div class="store-text">{{ veri.showcase_content || "Yazılmamış." }}</div>
        </details>
      </SeoCard>

      <!-- 🔴 Sınırı gizlemiyoruz. Bu metnin doğruluğu ürün teknik tablosu gibi
           doğrulanamıyor; okumadan göndermek riskli ve kullanıcı bunu bilmeli. -->
      <bl-alert v-if="taslakVar" class="verify-note" variant="warning" icon>
        Taslak metin doğrulanmadı. Sayısal iddialar engelleniyor ama diğer bilgiler kontrol edilemiyor; göndermeden önce okuyun.
      </bl-alert>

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

    <div v-else class="no-sel">
      <div class="no-sel-icon"><Icon name="fileEdit" :size="30" :stroke-width="1.6" /></div>
      <div class="no-sel-title">Soldan bir sayfa seçin</div>
      <div class="no-sel-sub">
        Başlık, açıklama ve tanıtım metnini düzenlemek için listeden bir sayfaya tıklayın.
        Liste, Google'da en çok görünen sayfalar üstte olacak şekilde sıralı.
      </div>
    </div>
  </section>
</template>

<style scoped>
/* Düzen ve ölçüler ProductDetail + MetaSeoCard ile aynı: iki ekran yan yana açıldığında
   başlık, hedef kelime satırı ve kart içi alanlar aynı yerde durur. */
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
  padding: 0 32px 48px;
}
.detail-header {
  position: sticky;
  top: 0;
  z-index: 2;
  margin: 0 -12px 4px;
  padding: 20px 12px 12px;
  background: var(--c-bg);
  border-bottom: 1px solid var(--c-border);
}
.prod-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.prod-head > div { flex: 1 1 14rem; }
.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
h1 {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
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
.meta-line {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
  flex-wrap: wrap;
}
.yayin {
  color: var(--c-mid);
  font-weight: var(--bl-font-weight-medium);
}
.yayin.aktif,
.pushed {
  color: var(--green);
  font-weight: var(--bl-font-weight-medium);
}
.slug { overflow-wrap: anywhere; }
.sep { color: var(--c-faint); }
.keyword-row {
  margin-top: 16px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.keyword-row label {
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-semibold);
  color: var(--c-mid);
  display: flex;
  align-items: center;
  gap: 8px;
}
.kw-input { flex: 1; min-width: 130px; max-width: 260px; }
.seo-conflict-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.seo-conflict-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0 4px 0 0;
  color: var(--amber);
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-semibold);
}
.shared-seo-status { margin: 12px 0; font-size: var(--bl-font-size-s); color: var(--c-mid); }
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
.field-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  min-height: 28px;
}
.field-head.mt { margin-top: 16px; }
.field-label {
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-semibold);
  color: var(--c-mid);
}
.meter {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
}
.track {
  flex: 1;
  height: 5px;
  border-radius: var(--bl-border-radius-s);
  background: var(--c-track);
  overflow: hidden;
}
.fill {
  height: 100%;
  border-radius: var(--bl-border-radius-s);
  transition: width 0.2s ease, background 0.2s ease;
}
.len {
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-semibold);
}
.range,
.hint {
  font-size: var(--bl-font-size-s);
  color: var(--c-faint);
}
.checks {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 8px;
}
.check {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: var(--bl-font-size-s);
}
.search-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
}
/* Mağazadaki hâl: yalnızca taslaktan farklıysa görünür, alanın hemen altında tek satır. */
.store-line {
  margin: 8px 0 0;
  font-size: var(--bl-font-size-s);
  line-height: 1.5;
  color: var(--c-soft);
  overflow-wrap: anywhere;
}
.store-k {
  margin-right: 8px;
  color: var(--c-faint);
  font-weight: var(--bl-font-weight-medium);
}
.store-block {
  margin-top: 12px;
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
}
.store-block summary {
  cursor: pointer;
  color: var(--accent);
  font-weight: var(--bl-font-weight-medium);
}
.store-text {
  margin-top: 8px;
  padding: 12px;
  max-height: 260px;
  overflow-y: auto;
  border: 1px solid var(--c-border-soft);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-input);
  color: var(--c-mid);
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.queries {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.query {
  padding: 2px 8px;
  border-radius: var(--bl-border-radius-pill);
  background: var(--c-chip);
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
}
.note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 12px 0 0;
  font-size: var(--bl-font-size-s);
  line-height: 1.55;
  color: var(--c-faint);
}
.field-head + .note { margin-top: 0; }
.note.warn { color: var(--warn-text); }
.note :deep(svg) { flex: none; margin-top: 2px; }
.verify-note {
  display: block;
  margin-top: 16px;
}
.publish-note {
  margin: 0;
  color: var(--c-mid);
  line-height: 1.55;
}
@container catalog-detail (max-width: 520px) {
  .ic { padding-inline: 20px; }
}
.no-sel {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--c-faint);
  padding: 40px;
}
.no-sel-icon {
  width: 64px;
  height: 64px;
  border-radius: var(--bl-border-radius-l);
  background: var(--c-panel);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 20px;
  color: var(--c-faint);
}
.no-sel-title {
  font-size: var(--bl-font-size-l);
  font-weight: var(--bl-font-weight-semibold);
  color: var(--c-soft);
}
.no-sel-sub {
  font-size: var(--bl-font-size-m);
  margin-top: 8px;
  color: var(--c-faint);
  text-align: center;
  max-width: 360px;
  line-height: 1.55;
}
</style>
