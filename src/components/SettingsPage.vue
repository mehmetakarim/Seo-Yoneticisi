<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { open, save } from "@tauri-apps/plugin-dialog";
import TeamBackupModal from "./TeamBackupModal.vue";
import SeoBackupPreview from "./SeoBackupPreview.vue";
import { openUrl } from "@tauri-apps/plugin-opener";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { api } from "../api";
import { syncTeamStoreInventory } from "../teamStorePages";
import { canRotateTeamIdeasoftToken, rotateTeamIdeasoftToken, testTeamIdeasoft } from "../teamIdeasoft";
import { configureTeamGemini, previewTeamGeminiMeta, teamGeminiRole, testTeamGemini } from "../teamGemini";
import { teamAccessIssue, teamProject, teamReachable, teamSession, teamUser, teamWorkspace } from "../teamConnection";
import { teamTodayMode, teamTodayScope } from "../teamToday";
import { useStore } from "../store";
import { BUCKET_LABEL } from "../buckets";
import type { SettingsTarget } from "../navigation";
import type { CalibrationRow, GeminiKullanim, SilenceState } from "../types";
import Icon from "./Icon.vue";
import HealthPanel from "./HealthPanel.vue";

const store = useStore();
const sections = [
  { id: "store", label: "Mağaza ve katalog", icon: "box", description: "IdeaSoft bağlantısı, XML akışı ve sayfa envanteri." },
  { id: "search", label: "Arama ve ölçüm", icon: "search", description: "Google Search Console ve SEO araştırması." },
  { id: "ai", label: "Yapay zekâ", icon: "sparkles", description: "Gemini bağlantısı, model sırası ve kullanım." },
  { id: "workflow", label: "İş akışı", icon: "clipboardList", description: "Teklif varsayılanlarını ve Bugün ekranındaki çalışma düzenini yönetin." },
  { id: "backup", label: "Yedekleme", icon: "database", description: "Yerel yedekler ve çalışma alanına veri aktarımı." },
  { id: "maintenance", label: "Bakım ve sürüm", icon: "badgeCheck", description: "Veri tazeliği, bağlantı durumu ve uygulama güncellemeleri." },
] as const;
type SettingsSection = typeof sections[number]["id"];
const activeSection = ref<SettingsSection>("store");
const currentSection = computed(() => sections.find((section) => section.id === activeSection.value)!);
const scrollPane = ref<HTMLElement | null>(null);
const inventoryDisclosure = ref<HTMLDetailsElement | null>(null);
const maintenanceOpened = ref(false);

function selectSection(section: SettingsSection) {
  if (section === activeSection.value) return;
  activeSection.value = section;
  if (section === "maintenance") maintenanceOpened.value = true;
  if (scrollPane.value) scrollPane.value.scrollTop = 0;
}

async function openFromHealth(target: SettingsTarget) {
  const section = target === "gemini" ? "ai" : target === "gsc" ? "search" : "store";
  selectSection(section);
  await nextTick();
  if (target === "inventory" && inventoryDisclosure.value) {
    inventoryDisclosure.value.open = true;
    inventoryDisclosure.value.querySelector("summary")?.focus();
  } else {
    scrollPane.value?.querySelector<HTMLElement>(".settings-heading h2")?.focus();
  }
}

const healthPanel = ref<InstanceType<typeof HealthPanel> | null>(null);
const sharedIntegrationScope = computed(() => JSON.stringify([teamProject.value, teamUser.value, teamWorkspace.value]));
const sharedGeminiReady = computed(() => !!teamSession.value && !!teamWorkspace.value &&
  teamReachable.value === true && !teamAccessIssue.value);
const sharedGeminiRole = ref<Awaited<ReturnType<typeof teamGeminiRole>>>(null);
const sharedGeminiCanTest = computed(() => sharedGeminiRole.value === "owner" || sharedGeminiRole.value === "editor");
const sharedGeminiKey = ref("");
type SharedGeminiAction = "test" | "save" | "reuse" | "preview";
const sharedGeminiBusy = ref<SharedGeminiAction | null>(null);
const sharedGeminiHint = ref("");
const sharedGeminiOk = ref(false);
const sharedGeminiPreview = ref<Awaited<ReturnType<typeof previewTeamGeminiMeta>> | null>(null);

watch([sharedIntegrationScope, sharedGeminiReady], async ([scope, ready], previous, onCleanup) => {
  if (scope !== previous?.[0]) {
    sharedGeminiRole.value = null;
    sharedGeminiKey.value = "";
    sharedGeminiHint.value = "";
    sharedGeminiOk.value = false;
    sharedGeminiPreview.value = null;
  }
  if (!ready) return;
  let current = true;
  onCleanup(() => { current = false; });
  const role = await teamGeminiRole().catch(() => null);
  if (current) sharedGeminiRole.value = role;
}, { immediate: true });

async function checkSharedGemini(action: SharedGeminiAction) {
  const saving = action === "save" || action === "reuse";
  if (sharedGeminiBusy.value || !sharedGeminiReady.value || !sharedGeminiCanTest.value ||
      (saving && sharedGeminiRole.value !== "owner")) return;
  const scope = sharedIntegrationScope.value;
  sharedGeminiBusy.value = action;
  sharedGeminiHint.value = "";
  sharedGeminiOk.value = false;
  sharedGeminiPreview.value = null;
  try {
    if (action === "preview") {
      const preview = await previewTeamGeminiMeta();
      if (scope === sharedIntegrationScope.value) sharedGeminiPreview.value = preview;
      return;
    }
    const key = action === "reuse" ? store.settings?.gemini_api_key ?? "" : sharedGeminiKey.value;
    const result = saving ? await configureTeamGemini(key) : await testTeamGemini();
    if (scope !== sharedIntegrationScope.value) return;
    sharedGeminiHint.value = result;
    sharedGeminiOk.value = true;
    if (saving) {
      sharedGeminiKey.value = "";
      void healthPanel.value?.kontrolEt();
    }
  } catch (error) {
    if (scope === sharedIntegrationScope.value) {
      sharedGeminiHint.value = error instanceof Error ? error.message
        : typeof error === "string" ? error : "Ortak Gemini işlemi tamamlanamadı.";
    }
  } finally {
    sharedGeminiBusy.value = null;
  }
}
const sharedIdeasoftBusy = ref(false);
const sharedIdeasoftHint = ref("");
const sharedIdeasoftOk = ref(false);
const ideaSecretsUrl = computed(() => {
  const match = /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/.exec(teamProject.value);
  return match ? `https://supabase.com/dashboard/project/${match[1]}/functions/secrets` : "";
});

watch(sharedIntegrationScope, () => {
  sharedIdeasoftHint.value = "";
  sharedIdeasoftOk.value = false;
});

async function openIdeaSecrets() {
  if (!ideaSecretsUrl.value) return;
  try {
    await openUrl(ideaSecretsUrl.value);
  } catch {
    store.toast("Supabase Secrets ekranı açılamadı.", "error");
  }
}

async function checkSharedIdeasoft() {
  if (sharedIdeasoftBusy.value) return;
  const scope = sharedIntegrationScope.value;
  sharedIdeasoftBusy.value = true;
  sharedIdeasoftHint.value = "";
  sharedIdeasoftOk.value = false;
  try {
    const result = await testTeamIdeasoft();
    if (scope === sharedIntegrationScope.value) {
      sharedIdeasoftHint.value = result;
      sharedIdeasoftOk.value = true;
    }
  } catch (error) {
    if (scope === sharedIntegrationScope.value) {
      sharedIdeasoftHint.value = error instanceof Error ? error.message : "Ortak bağlantı doğrulanamadı.";
    }
  } finally {
    sharedIdeasoftBusy.value = false;
  }
}

// --- Odak seansı (Faz S) ---
const seansDk = ref(25);
const molaDk = ref(5);
const kalibrasyon = ref<CalibrationRow[]>([]);
// ♻️ Kova adları `buckets.ts`te. 🔴 Burada ÜÇÜNCÜ kopya duruyordu ve `Record<string, string>`
// olduğu için Faz C'nin 6. kovası eklendiğinde derleyici uyarmadı: Ayarlar'daki kalibrasyon
// listesi "Müşteri" yerine ham "contact" yazacaktı. Diğer iki kopya `Record<Bucket, string>`
// olduğu için anında patlamıştı. Ders: gevşek tip, kopyayı görünmez yapıyor.

// --- Teklif varsayılanları (Faz T) ---
// ⚠️ Buradaki KDV oranı YALNIZCA elle satırlar için. Katalog satırları ürünün kendi oranını
// alıyor — ölçüldü (2026-08-10): katalogda %20 ve %10 birlikte var, tek ayara indirgenemez.
const teklifKdv = ref(20);
const teklifGun = ref(15);
// ⚠️ Satıcı adı kodda SABİT DEĞİL: uygulama kişiselleştirilmemiş, her mağaza kendi adını yazar.
const teklifSatici = ref("");
const teklifDipnot = ref("");

// --- Sessizlik eşiği (Faz C2) ---
// 🔴 Eşik KAPALI doğuyor (0). Veri yokken eşik uydurmak Faz D'de elenen kalemin aynısı olurdu;
// buradaki fark, uygulamanın zamanla kullanıcının KENDİ verisinden bir sayı önermesi — ve o
// sayının yine de sessizce yazılmaması.
const sessizlik = ref<SilenceState>({ days: 0, suggestion: null, sample_contacts: 0 });
const sessizGun = ref<number | "">("");
const reminderEnabled = ref(false);
const workflowDraft = computed(() => ({
  quote: [teklifKdv.value, teklifGun.value, teklifSatici.value.trim(), teklifDipnot.value.trim()] as const,
  focus: [seansDk.value, molaDk.value] as const,
  reminderDays: reminderEnabled.value ? sessizGun.value : 0,
}));
const savedWorkflow = ref<typeof workflowDraft.value | null>(null);
const workflowSaving = ref(false);
const workflowMessage = ref("");
const workflowError = ref(false);
const workflowChanges = computed(() => {
  const saved = savedWorkflow.value;
  const draft = workflowDraft.value;
  return {
    quote: !!saved && draft.quote.some((value, index) => value !== saved.quote[index]),
    focus: !!saved && draft.focus.some((value, index) => value !== saved.focus[index]),
    reminder: !!saved && draft.reminderDays !== saved.reminderDays,
  };
});
const workflowDirty = computed(() => Object.values(workflowChanges.value).some(Boolean));

watch(workflowDraft, () => {
  workflowMessage.value = "";
  workflowError.value = false;
});

async function saveWorkflow() {
  const saved = savedWorkflow.value;
  const draft = workflowDraft.value;
  const changes = workflowChanges.value;
  if (!saved || workflowSaving.value || !workflowDirty.value || draft.reminderDays === "") return;

  workflowSaving.value = true;
  workflowMessage.value = "";
  workflowError.value = false;
  const reminderDays = draft.reminderDays;
  const edits = [
    { label: "Teklif", changed: changes.quote, save: async () => {
      await api.setQuoteDefaults(...draft.quote);
      saved.quote = draft.quote;
    } },
    { label: "Odak seansı", changed: changes.focus, save: async () => {
      await api.setFocusDurations(...draft.focus);
      saved.focus = draft.focus;
      void store.loadSession();
    } },
    { label: "Müşteri hatırlatması", changed: changes.reminder, save: async () => {
      await api.setSilenceDays(reminderDays);
      saved.reminderDays = reminderDays;
      sessizlik.value.days = reminderDays;
      void store.loadToday();
    } },
  ].filter((edit) => edit.changed);

  const results = await Promise.allSettled(edits.map((edit) => edit.save()));
  const failed = edits.filter((_, index) => results[index].status === "rejected");
  workflowError.value = failed.length > 0;
  workflowMessage.value = failed.length
    ? `${failed.map((edit) => edit.label).join(", ")} kaydedilemedi. Tekrar deneyin.`
    : "Değişiklikler kaydedildi.";
  workflowSaving.value = false;
}

const feedUrl = ref("");
const geminiKey = ref("");
const capsolverKey = ref("");
const seoCountry = ref("tr");
const gscSiteUrl = ref("");
const ideasoftDomain = ref("");
const ideasoftToken = ref("");
const showIsToken = ref(false);
const isHint = ref("");
const isOk = ref(false);
const isBusy = ref(false);
const editedIdeaToken = ref(false);
watch([ideasoftDomain, ideasoftToken], () => { isHint.value = ""; });
watch(sharedIntegrationScope, () => { editedIdeaToken.value = false; });
const gscEmail = ref("");
const showKey = ref(false);
const showCapKey = ref(false);
const xmlHint = ref("");
const xmlOk = ref(false);
const keyHint = ref("");
const keyOk = ref(false);
const capHint = ref("");
const capOk = ref(false);
const gscHint = ref("");
const gscOk = ref(false);
const showGuide = ref(false);
const importHint = ref(".db veya .json dosyası seçin");
const backupFormat = ref<"db" | "json">("db");
const restoreDialog = ref<HTMLDialogElement | null>(null);
const restorePath = ref("");
const restoreBusy = ref(false);
const showTeamBackup = ref(false);
const showSeoBackup = ref(false);

function loadSettingsFields() {
  if (!store.settings) return;
  feedUrl.value = store.settings.feed_url;
  geminiKey.value = store.settings.gemini_api_key;
  capsolverKey.value = store.settings.capsolver_api_key;
  seoCountry.value = store.settings.seo_country || "tr";
  gscSiteUrl.value = store.settings.gsc_site_url;
  ideasoftDomain.value = store.settings.ideasoft_domain;
  ideasoftToken.value = store.settings.ideasoft_token;
  gscEmail.value = store.settings.gsc_client_email;
  editedIdeaToken.value = false;
}

async function loadWorkflow() {
  // Odak seansı: kayıtlı süreler + ölçüm durumu.
  await store.loadSession();
  seansDk.value = store.session?.planned_minutes ?? 25;
  molaDk.value = store.session?.break_minutes ?? 5;
  const focusScope = teamTodayScope();
  kalibrasyon.value = !teamTodayMode() || focusScope ? await api.getFocusCalibration(focusScope).catch(() => []) : [];
  const td = await api.getQuoteDefaults().catch(() => null);
  if (td) {
    teklifKdv.value = td.tax_rate;
    teklifGun.value = td.valid_days;
    teklifSatici.value = td.seller;
    teklifDipnot.value = td.footer;
  }
  sessizlik.value = await api
    .getSilenceState()
    .catch(() => ({ days: 0, suggestion: null, sample_contacts: 0 }));
  reminderEnabled.value = sessizlik.value.days > 0;
  sessizGun.value = sessizlik.value.days || "";
  savedWorkflow.value = workflowDraft.value;
}

onMounted(async () => {
  if (store.settingsTarget) {
    void openFromHealth(store.settingsTarget);
    store.settingsTarget = null;
  }
  if (!store.settings) store.settings = await api.getSettings();
  loadSettingsFields();
  await Promise.all([zincirleriYukle(), kullanimiYukle(), loadWorkflow()]);
});

// ===================== Model zinciri ve kullanım (Faz G) =====================
//
// 🔴 Bu bölümün varlık sebebi: model listesi kodda sabitti ve bayatlaması üretimi
// durduruyordu. 2026-07-28'de `gemini-1.5-flash` emekli olunca üretim tamamen durdu ve
// düzeltmek YENİ SÜRÜM gerektirdi. Liste artık ayarlarda; üstelik seçenekler Google'dan
// canlı geliyor, yani emekli bir model kullanıcının karşısına hiç çıkmıyor.

interface Zincir {
  ad: "uretim" | "sohbet";
  baslik: string;
  aciklama: string;
  liste: string[];
  varsayilan: string[];
  secim: string;
}

// ===================== Sayfa envanteri (Faz İ) =====================
const envanter = ref<[string, number, number, number][]>([]);
const envYukleniyor = ref(false);
const envHint = ref("");
const envHataMi = ref(false);
const ENV_AD: Record<string, string> = {
  category: "Kategori",
  brand: "Marka",
  blog: "İçerik",
};

async function envanterCek() {
  envYukleniyor.value = true;
  envHint.value = "";
  try {
    const r = await syncTeamStoreInventory();
    envanter.value = r.by_kind;
    envHataMi.value = false;
    envHint.value = "shared_pending" in r && r.shared_pending
      ? `${r.total} kayıt alındı. Yerel kuyrukta korunuyor, Supabase'e eşitlenmesi bekleniyor.`
      : `${r.total} kayıt alındı.`;
    void healthPanel.value?.kontrolEt();
  } catch (e) {
    envHataMi.value = true;
    envHint.value = String(e);
  } finally {
    envYukleniyor.value = false;
  }
}

const modeller = ref<string[]>([]);
const modelYukleniyor = ref(false);
const modelHint = ref("");
const modelHataMi = ref(false);
const denenen = ref("");
const deneme = ref<Record<string, { ok: boolean; metin: string }>>({});
const kullanim = ref<GeminiKullanim | null>(null);
const kayitliZincir = ref("");

const zincirler = ref<Zincir[]>([
  {
    ad: "uretim",
    baslik: "Üretim zinciri",
    aciklama:
      "Meta, açıklama, teknik tablo ve halef önerisi bu sırayla denenir. Kaliteli ama kotası dar modeller başta, havuzu geniş olanlar sonda.",
    liste: [],
    varsayilan: [],
    secim: "",
  },
  {
    ad: "sohbet",
    baslik: "Asistan zinciri",
    aciklama:
      "Asistan ayrı bir zincir kullanır — bilerek. Sohbet, üretimin dar günlük kotasını tüketirse asıl işinizi yapamaz hâle gelirsiniz.",
    liste: [],
    varsayilan: [],
    secim: "",
  },
]);

/** Kaydedilmemiş değişiklik var mı? Kaydet düğmesi buna bakıyor. */
const zincirKirli = computed(
  () => JSON.stringify(zincirler.value.map((z) => z.liste)) !== kayitliZincir.value,
);

/** Türkçe ondalık: 1.8 değil 1,8. Uygulamanın geri kalanı da böyle yazıyor. */
const ondalik = (n: number) => n.toFixed(1).replace(".", ",");

/** Grafiğin tavanı: en yoğun gün. En az 1 — sıfıra bölmeyi engeller. */
const grafikTavan = computed(() =>
  Math.max(1, ...(kullanim.value?.gunler ?? []).map((g) => g.istek)),
);

async function zincirleriYukle() {
  try {
    const c = await api.getModelChains();
    zincirler.value[0].liste = [...c.uretim];
    zincirler.value[0].varsayilan = c.uretim_varsayilan;
    zincirler.value[1].liste = [...c.sohbet];
    zincirler.value[1].varsayilan = c.sohbet_varsayilan;
    kayitliZincir.value = JSON.stringify([c.uretim, c.sohbet]);
  } catch (e) {
    store.toast(String(e), "error");
  }
}

async function kullanimiYukle() {
  try {
    kullanim.value = await api.geminiUsage();
  } catch (e) {
    store.toast(String(e), "error");
  }
}

async function modelleriGetir() {
  modelYukleniyor.value = true;
  modelHint.value = "";
  try {
    modeller.value = await api.listGeminiModels();
    modelHataMi.value = false;
    modelHint.value = `${modeller.value.length} model bulundu.`;
  } catch (e) {
    modelHataMi.value = true;
    modelHint.value = String(e);
  } finally {
    modelYukleniyor.value = false;
  }
}

/**
 * Tek modeli dener.
 *
 * ⚠️ Bu gerçek bir istek: kotadan düşer ve sayaca yazılır. Listenin "var" demesi yetmiyor —
 * uygulamanın isteği `system_instruction` + `responseSchema` kullanıyor ve her model ikisini
 * birden desteklemiyor; uç nokta bunu söylemiyor.
 */
async function dene(model: string) {
  denenen.value = model;
  try {
    deneme.value[model] = { ok: true, metin: await api.probeGeminiModel(model) };
  } catch (e) {
    deneme.value[model] = { ok: false, metin: String(e) };
  } finally {
    denenen.value = "";
    void kullanimiYukle(); // deneme de kotadan düştü; sayaç güncellensin
  }
}

function tasi(z: Zincir, i: number, yon: number) {
  const j = i + yon;
  [z.liste[i], z.liste[j]] = [z.liste[j], z.liste[i]];
}

function cikar(z: Zincir, i: number) {
  z.liste.splice(i, 1);
}

function ekle(z: Zincir) {
  if (z.secim && !z.liste.includes(z.secim)) z.liste.push(z.secim);
  z.secim = "";
}

function varsayilana(z: Zincir) {
  z.liste = [...z.varsayilan];
}

async function zincirleriKaydet() {
  try {
    await api.setModelChains(zincirler.value[0].liste, zincirler.value[1].liste);
    kayitliZincir.value = JSON.stringify(zincirler.value.map((z) => z.liste));
    store.toast("Model zincirleri kaydedildi.", "ok");
  } catch (e) {
    store.toast(String(e), "error");
  }
}

async function persist(): Promise<boolean> {
  try {
    await api.saveSettings(
      feedUrl.value,
      geminiKey.value,
      capsolverKey.value,
      seoCountry.value,
      gscSiteUrl.value,
    );
    store.settings = await api.getSettings();
    return true;
  } catch (e) {
    store.toast(String(e), "error");
    return false;
  }
}

async function uploadSa() {
  try {
    const path = await open({
      title: "Service-account JSON seç",
      multiple: false,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (!path || Array.isArray(path)) return;
    gscEmail.value = await api.setGscServiceAccount(path);
    store.settings = await api.getSettings();
    gscOk.value = true;
    gscHint.value = "Service-account yüklendi";
    store.toast("GSC service-account yüklendi", "ok");
  } catch (e) {
    gscOk.value = false;
    gscHint.value = String(e);
  }
}

async function removeSa() {
  try {
    await api.clearGscServiceAccount();
    gscEmail.value = "";
    gscHint.value = "";
    store.settings = await api.getSettings();
  } catch (e) {
    store.toast(String(e), "error");
  }
}

async function testGsc() {
  gscHint.value = "Test ediliyor…";
  gscOk.value = false;
  try {
    const msg = await api.testGscCredentials();
    gscOk.value = true;
    gscHint.value = msg;
  } catch (e) {
    gscOk.value = false;
    gscHint.value = String(e);
  }
}

const guideSteps: { t: string; s: string; url?: string; urlLabel?: string }[] = [
  {
    t: "Google Cloud projesi oluştur",
    s: "console.cloud.google.com → üstteki proje seçiciden yeni bir proje oluştur.",
    url: "https://console.cloud.google.com/projectcreate",
    urlLabel: "Proje oluştur",
  },
  {
    t: "Search Console API'yi etkinleştir",
    s: "API Library'de 'Google Search Console API'yi bul ve Etkinleştir'e bas.",
    url: "https://console.cloud.google.com/apis/library/searchconsole.googleapis.com",
    urlLabel: "API'yi aç",
  },
  {
    t: "Service Account + JSON anahtar",
    s: "IAM & Admin → Service Accounts → oluştur → Keys sekmesi → Add Key → JSON indir.",
    url: "https://console.cloud.google.com/iam-admin/serviceaccounts",
    urlLabel: "Service Accounts",
  },
  {
    t: "GSC mülküne kullanıcı ekle",
    s: "Search Console → Ayarlar → Kullanıcılar ve izinler → service-account e-postasını 'Tam' yetkiyle ekle.",
    url: "https://search.google.com/search-console/users",
    urlLabel: "GSC kullanıcıları",
  },
  {
    t: "JSON'u buraya yükle",
    s: "İndirdiğin JSON'u aşağıdaki 'JSON yükle' ile seç, mülk adresini gir (ör. sc-domain:siteniz.com), Bağlantıyı test et.",
  },
];

// Teknik tablo için siteye bir kez eklenmesi gereken CSS — burada referans olarak saklanır,
// tema dosyasından silinirse buradan yeniden alınabilir.
const TECH_TABLE_CSS = `.teknik-tablo { width: 100%; border-collapse: collapse; margin-bottom: 24px; }

/* Grup başlığı — mevcut thead-light görünümüyle aynı, eski tablolar da uyumlu kalsın */
.teknik-tablo caption,
.teknik-tablo .thead-light th:first-child {
  caption-side: top;                /* Bootstrap'i ez */
  text-align: left;
  font-weight: 600; font-size: 15px; color: #1d1d1f;
  background: #f5f5f7; padding: 10px 12px; border-radius: 8px 8px 0 0;
}

.teknik-tablo th, .teknik-tablo td {
  padding: 12px; text-align: left; vertical-align: top;
  border-bottom: 1px solid #ececef;
  overflow-wrap: anywhere; line-height: 1.5;
}
.teknik-tablo th[scope="row"] { width: 35%; font-weight: 500; color: #5a5a5e; }
.teknik-tablo td { color: #1d1d1f; font-variant-numeric: tabular-nums; }
.teknik-tablo tr:last-child th, .teknik-tablo tr:last-child td { border-bottom: 0; }

@media (max-width: 576px) {
  .teknik-tablo th[scope="row"] { width: 42%; }
  .teknik-tablo th, .teknik-tablo td { padding: 11px 8px; font-size: 14px; }
}`;

const cssOpen = ref(false);
const cssCopied = ref(false);
async function copyCss() {
  try {
    await writeText(TECH_TABLE_CSS);
    cssCopied.value = true;
    setTimeout(() => (cssCopied.value = false), 1600);
  } catch {
    store.toast("Panoya kopyalanamadı", "error");
  }
}

async function openGuideLink(url?: string) {
  if (url) {
    try {
      await openUrl(url);
    } catch {
      store.toast("Bağlantı açılamadı", "error");
    }
  }
}

async function testIdeasoft() {
  if (isBusy.value || sharedIdeasoftBusy.value) return;
  const domain = ideasoftDomain.value;
  const token = ideasoftToken.value;
  const scope = sharedIntegrationScope.value;
  const workspace = teamWorkspace.value;
  const allowedToReplace = editedIdeaToken.value;
  const current = () => domain === ideasoftDomain.value && token === ideasoftToken.value && scope === sharedIntegrationScope.value;
  isBusy.value = true;
  isHint.value = "";
  isOk.value = false;
  try {
    const result = await api.testAndSaveIdeasoftConnection(domain, token);
    if (!current()) return;
    if (store.settings) {
      store.settings.ideasoft_domain = domain.trim();
      store.settings.ideasoft_token = token.trim();
      store.settings.ideasoft_active = true;
    }
    isHint.value = result;
    isOk.value = true;
    if (!workspace) return;
    const canRotate = await canRotateTeamIdeasoftToken();
    if (!current()) return;
    if (!canRotate) {
      isHint.value = "Cihaz bağlantısı doğrulandı. Ortak token’ı çalışma alanı sahibi güncelleyebilir.";
      return;
    }
    const rotated = await rotateTeamIdeasoftToken(domain, token, allowedToReplace);
    if (!current()) return;
    editedIdeaToken.value = false;
    sharedIdeasoftOk.value = true;
    sharedIdeasoftHint.value = rotated ? "Ortak IdeaSoft token’ı güncellendi." : "Ortak IdeaSoft bağlantısı doğrulandı.";
    isHint.value = rotated ? "Cihaz bağlantısı doğrulandı ve ortak token güncellendi." : "Cihaz ve ortak IdeaSoft bağlantıları doğrulandı.";
    void healthPanel.value?.kontrolEt();
  } catch (e) {
    if (current()) {
      const message = e instanceof Error ? e.message : String(e);
      if (isOk.value) {
        sharedIdeasoftOk.value = false;
        sharedIdeasoftHint.value = message;
        isHint.value = "Cihaz bağlantısı doğrulandı. " + message;
        isOk.value = false;
      } else {
        isHint.value = message;
      }
    }
  } finally {
    isBusy.value = false;
  }
}

async function testCapsolver() {
  try {
    const msg = await api.testCapsolverKey(capsolverKey.value);
    capOk.value = true;
    capHint.value = msg;
    await persist();
  } catch (e) {
    capOk.value = false;
    capHint.value = String(e);
  }
}

async function testXml() {
  xmlHint.value = "Test ediliyor…";
  xmlOk.value = false;
  try {
    const n = await api.testFeedUrl(feedUrl.value);
    xmlOk.value = true;
    xmlHint.value = `Bağlantı doğrulandı · ${n} ürün bulundu`;
    await persist();
  } catch (e) {
    xmlOk.value = false;
    xmlHint.value = String(e);
  }
}

async function testKey() {
  try {
    const msg = await api.testGeminiKey(geminiKey.value);
    keyOk.value = true;
    keyHint.value = msg;
    await persist();
  } catch (e) {
    keyOk.value = false;
    keyHint.value = String(e);
  }
}

function lastBackup(): string {
  const v = store.settings?.last_backup_at;
  if (!v) return "henüz yedek alınmadı";
  return v.replace("T", " ").slice(0, 16);
}

async function doExport(format: "db" | "json") {
  try {
    const path = await save({
      title: "Veritabanını dışa aktar",
      defaultPath: `seo-yedek-${new Date().toISOString().slice(0, 10)}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (!path) return;
    await api.exportDb(path, format);
    store.settings = await api.getSettings();
    store.toast(`Yedek dışa aktarıldı (.${format})`, "ok");
  } catch (e) {
    store.toast(String(e), "error");
  }
}

async function chooseBackup() {
  try {
    const path = await open({
      title: "Yedekten içe aktar",
      multiple: false,
      filters: [{ name: "Yedek", extensions: ["db", "json"] }],
    });
    if (!path || Array.isArray(path)) return;
    restorePath.value = path;
    restoreDialog.value?.showModal();
  } catch (e) {
    store.toast(String(e), "error");
  }
}

async function restoreBackup() {
  if (!restorePath.value || restoreBusy.value) return;
  restoreBusy.value = true;
  try {
    await api.importDb(restorePath.value);
    importHint.value = "Geri yükleme tamamlandı";
    restoreDialog.value?.close();
    await store.reload();
    if (store.rows.length) await store.select(store.rows[0].sku);
    store.settings = await api.getSettings();
    loadSettingsFields();
    xmlHint.value = keyHint.value = capHint.value = gscHint.value = isHint.value = "";
    await Promise.all([zincirleriYukle(), kullanimiYukle(), loadWorkflow()]);
    store.lastSync = await api.getLastSync();
    store.toast("Yedek geri yüklendi", "ok");
  } catch (e) {
    store.toast(String(e), "error");
  } finally {
    restoreBusy.value = false;
  }
}
</script>

<template>
  <div class="settings">
    <div class="settings-shell">
      <nav class="settings-nav" aria-label="Ayar bölümleri">
        <button
          v-for="section in sections"
          :id="'settings-nav-' + section.id"
          :key="section.id"
          type="button"
          class="settings-nav-button"
          :class="{ active: activeSection === section.id }"
          :aria-current="activeSection === section.id ? 'true' : undefined"
          :aria-controls="'settings-' + section.id"
          @click="selectSection(section.id)"
        >
          <Icon :name="section.icon" :size="17" aria-hidden="true" />
          <span>{{ section.label }}</span>
        </button>
      </nav>

      <div ref="scrollPane" class="settings-content om-scroll">
        <div class="settings-layout">
          <header class="settings-heading">
            <h2 :key="activeSection" tabindex="-1">{{ currentSection.label }}</h2>
            <p>{{ currentSection.description }}</p>
          </header>

          <section v-show="activeSection === 'store'" id="settings-store" class="settings-panel" aria-labelledby="settings-nav-store">
            <article class="card">
              <header class="card-head">
                <div>
                  <h3 class="ch-title">IdeaSoft</h3>
                  <p class="ch-sub">Ürün, kategori, marka ve blog kayıtlarına erişim.</p>
                </div>
                <span v-if="store.settings?.ideasoft_active" class="settings-pill">
                  <Icon name="check" :size="13" aria-hidden="true" /> Cihazda kayıtlı
                </span>
              </header>
              <form class="card-body" @submit.prevent="testIdeasoft">
                <div class="settings-fields">
                  <div>
                    <label class="lbl" for="local-ideasoft-origin">Mağaza adresi</label>
                    <input id="local-ideasoft-origin" v-model="ideasoftDomain" class="fx inp" :disabled="isBusy"
                           placeholder="https://magazaniz.myideasoft.com" />
                  </div>
                  <div>
                    <label class="lbl" for="local-ideasoft-token">Access Token</label>
                    <div class="key-wrap">
                      <input id="local-ideasoft-token" v-model="ideasoftToken" class="fx inp"
                             :type="showIsToken ? 'text' : 'password'" :disabled="isBusy"
                             autocomplete="off" spellcheck="false" placeholder="IdeaSoft panelindeki token"
                             @input="editedIdeaToken = true" />
                      <button class="eye" type="button" :aria-pressed="showIsToken"
                              :aria-label="showIsToken ? 'Token’ı gizle' : 'Token’ı göster'" @click="showIsToken = !showIsToken">
                        <Icon name="eye" :size="15" />
                      </button>
                    </div>
                  </div>
                </div>
                <div class="settings-actions">
                  <p v-if="teamWorkspace" class="zhint">Çalışma alanı sahibi aynı mağaza için yeni token’ı kaydettiğinde ekip bağlantısı da güncellenir.</p>
                  <button class="solid" type="submit" :disabled="isBusy || sharedIdeasoftBusy">
                    <Icon :name="isBusy ? 'refresh' : 'check'" :size="14" :class="{ spin: isBusy }" />
                    {{ isBusy ? "Doğrulanıyor…" : "Bağlantıyı doğrula ve kaydet" }}
                  </button>
                </div>
                <p v-if="isHint" class="fhint" role="status" :class="{ success: isOk, error: !isOk }">{{ isHint }}</p>
              </form>
              <details v-if="teamWorkspace" class="settings-disclosure inside-card">
                <summary><Icon name="link" :size="16" /> <span>Ortak bağlantı araçları</span><Icon class="disclosure-arrow" name="arrowRight" :size="15" /></summary>
                <div class="disclosure-content">
                  <div class="css-row">
                    <button class="ghost" type="button" :disabled="sharedIdeasoftBusy || isBusy" @click="checkSharedIdeasoft">
                      {{ sharedIdeasoftBusy ? "Kontrol ediliyor…" : "Ortak bağlantıyı test et" }}
                    </button>
                    <button v-if="ideaSecretsUrl" class="ghost" type="button" @click="openIdeaSecrets">
                      <Icon name="external" :size="13" /> Supabase Secrets
                    </button>
                  </div>
                  <p v-if="sharedIdeasoftHint" class="fhint" role="status" :class="{ success: sharedIdeasoftOk, error: !sharedIdeasoftOk }">{{ sharedIdeasoftHint }}</p>
                </div>
              </details>
            </article>

            <details class="settings-disclosure">
              <summary><Icon name="link" :size="16" /> <span>XML ürün akışı</span><Icon class="disclosure-arrow" name="arrowRight" :size="15" /></summary>
              <div class="disclosure-content">
                <label class="lbl" for="device-feed-url">{{ teamWorkspace ? "Bu cihazın XML adresi" : "XML adresi" }}</label>
                <div class="input-row">
                  <input id="device-feed-url" v-model="feedUrl" class="fx inp" placeholder="https://siteniz.com/feed/urunler.xml" @change="persist" />
                  <button class="ghost" type="button" @click="testXml">Bağlantıyı test et</button>
                </div>
                <p v-if="xmlHint" class="fhint" role="status" :class="{ success: xmlOk, error: !xmlOk }">{{ xmlHint }}</p>
              </div>
            </details>

            <details ref="inventoryDisclosure" class="settings-disclosure">
              <summary><Icon name="archive" :size="16" /> <span>Sayfa envanteri</span><Icon class="disclosure-arrow" name="arrowRight" :size="15" /></summary>
              <div class="disclosure-content">
                <div class="settings-actions">
                  <p class="zhint">Kategori, marka ve blog kayıtlarını yeniler. İçerik açığı analizi bu listeyi kullanır.</p>
                  <button class="ghost" :disabled="envYukleniyor" @click="envanterCek">
                    <Icon name="refresh" :size="14" :class="{ spin: envYukleniyor }" />
                    {{ envYukleniyor ? "Yenileniyor…" : "Envanteri yenile" }}
                  </button>
                </div>
                <p v-if="envHint" class="fhint" role="status" :class="{ error: envHataMi }">{{ envHint }}</p>
                <div v-if="envanter.length" class="env-tablo">
                  <div class="env-sat env-bas"><span>Sayfa türü</span><span>Kayıt</span><span>Görünen</span><span>Eksik meta</span></div>
                  <div v-for="[tip, kayit, gorunen, eksik] in envanter" :key="tip" class="env-sat">
                    <span class="env-ad">{{ ENV_AD[tip] || tip }}</span>
                    <span class="env-say">{{ kayit }}</span>
                    <span class="env-say">{{ gorunen }}</span>
                    <span class="env-eksik" :class="{ var: eksik > 0 }">{{ eksik }}</span>
                  </div>
                  <p class="fhint">Görünen, son analizde arama sonuçlarında bulunan sayfa sayısıdır.</p>
                </div>
              </div>
            </details>

            <details class="settings-disclosure">
              <summary><Icon name="code" :size="16" /> <span>Teknik tablo stili</span><Icon class="disclosure-arrow" name="arrowRight" :size="15" /></summary>
              <div class="disclosure-content">
                <p class="zhint">Teknik tabloların mağazada doğru görünmesi için bu CSS’i tema dosyanıza ekleyin.</p>
                <div class="css-row">
                  <button class="solid" @click="copyCss">
                    <Icon :name="cssCopied ? 'check' : 'copy'" :size="14" /> {{ cssCopied ? "Kopyalandı" : "CSS’i kopyala" }}
                  </button>
                  <button class="ghost" :aria-expanded="cssOpen" @click="cssOpen = !cssOpen">{{ cssOpen ? "Kodu gizle" : "Kodu göster" }}</button>
                </div>
                <pre v-if="cssOpen" class="css-block om-scroll">{{ TECH_TABLE_CSS }}</pre>
              </div>
            </details>
          </section>

          <section v-show="activeSection === 'search'" id="settings-search" class="settings-panel" aria-labelledby="settings-nav-search">
            <article class="card">
              <header class="card-head">
                <div>
                  <h3 class="ch-title">Google Search Console</h3>
                  <p class="ch-sub">Arama sorgularını ve SEO değişikliklerinin sonuçlarını ölçün.</p>
                </div>
                <button type="button" class="ghost" @click="showGuide = true"><Icon name="info" :size="14" /> Kurulum rehberi</button>
              </header>
              <div class="card-body">
                <div>
                  <label class="lbl" for="gsc-property">Mülk adresi</label>
                  <input id="gsc-property" v-model="gscSiteUrl" class="fx inp" placeholder="sc-domain:siteniz.com veya https://siteniz.com/" @change="persist" />
                </div>
                <div>
                  <div class="lbl">Hizmet hesabı</div>
                  <div v-if="gscEmail" class="sa-loaded">
                    <div class="sa-info"><Icon name="badgeCheck" :size="16" class="success" /><span class="sa-email">{{ gscEmail }}</span></div>
                    <div class="sa-actions">
                      <button class="ghost" type="button" @click="testGsc">Bağlantıyı test et</button>
                      <button class="ghost danger" type="button" @click="removeSa">Kaldır</button>
                    </div>
                  </div>
                  <button v-else class="ghost" type="button" @click="uploadSa"><Icon name="upload" :size="14" /> JSON yükle</button>
                  <p v-if="gscHint" class="fhint" role="status" :class="{ success: gscOk, error: !gscOk }">{{ gscHint }}</p>
                </div>
              </div>
            </article>

            <details class="settings-disclosure">
              <summary><Icon name="chartLine" :size="16" /> <span>SEO araştırması</span><Icon class="disclosure-arrow" name="arrowRight" :size="15" /></summary>
              <div class="disclosure-content">
                <label class="lbl" for="capsolver-key">CapSolver API anahtarı</label>
                <div class="input-row">
                  <div class="key-wrap">
                    <input id="capsolver-key" v-model="capsolverKey" class="fx inp" :type="showCapKey ? 'text' : 'password'"
                           autocomplete="off" spellcheck="false" placeholder="CAP-…" @change="persist" />
                    <button class="eye" type="button" :aria-pressed="showCapKey" :aria-label="showCapKey ? 'Anahtarı gizle' : 'Anahtarı göster'" @click="showCapKey = !showCapKey">
                      <Icon name="eye" :size="15" />
                    </button>
                  </div>
                  <button class="ghost" @click="testCapsolver">Anahtarı test et</button>
                </div>
                <p class="fhint" role="status" :class="{ success: capHint && capOk, error: capHint && !capOk }">
                  {{ capHint || "Ahrefs üzerinden anahtar kelime araştırması için kullanılır." }}
                </p>
                <div class="follow-up-field">
                  <label class="lbl" for="research-country">Araştırma ülkesi</label>
                  <div class="input-row">
                    <input id="research-country" v-model="seoCountry" class="fx inp country" maxlength="2" placeholder="tr" @change="persist" />
                    <span class="country-hint">İki harfli ülke kodu, ör. tr</span>
                  </div>
                </div>
              </div>
            </details>
          </section>

          <section v-show="activeSection === 'ai'" id="settings-ai" class="settings-panel" aria-labelledby="settings-nav-ai">
            <article v-if="teamWorkspace" class="card">
              <header class="card-head">
                <div>
                  <h3 class="ch-title">Ortak Gemini</h3>
                  <p class="ch-sub">Cihaz anahtarı girilmediyse ürün ve mağaza sayfası üretimi bu bağlantıyı kullanır.</p>
                </div>
                <button v-if="sharedGeminiCanTest" type="button" class="ghost"
                        :disabled="!sharedGeminiReady || !!sharedGeminiBusy" @click="checkSharedGemini('test')">
                  <Icon name="refresh" :size="14" :class="{ spin: sharedGeminiBusy === 'test' }" />
                  {{ sharedGeminiBusy === "test" ? "Kontrol ediliyor…" : "Bağlantıyı test et" }}
                </button>
              </header>
              <div class="card-body">
                <form v-if="sharedGeminiRole === 'owner'" @submit.prevent="checkSharedGemini('save')">
                  <label class="lbl" for="shared-gemini-key">Yeni Gemini API anahtarı</label>
                  <div class="input-row">
                    <input id="shared-gemini-key" v-model="sharedGeminiKey" class="fx inp" type="password"
                           autocomplete="off" spellcheck="false" maxlength="1024"
                           :disabled="!sharedGeminiReady || !!sharedGeminiBusy" required />
                    <button class="solid" type="submit" :disabled="!sharedGeminiReady || !!sharedGeminiBusy || !sharedGeminiKey.trim()">
                      {{ sharedGeminiBusy === "save" ? "Doğrulanıyor…" : "Doğrula ve ekibe kaydet" }}
                    </button>
                  </div>
                </form>
                <p v-if="!sharedGeminiReady" class="zhint">Supabase bağlantısı bekleniyor.</p>
                <p v-else-if="sharedGeminiRole === 'viewer'" class="zhint">Bağlantıyı çalışma alanı sahibi veya düzenleyici test edebilir.</p>
                <p v-else-if="!sharedGeminiRole" class="zhint">Bağlantı yetkisi henüz doğrulanmadı.</p>
                <p v-if="sharedGeminiHint" class="fhint" role="status" :class="{ success: sharedGeminiOk, error: !sharedGeminiOk }">{{ sharedGeminiHint }}</p>
                <div v-if="sharedGeminiPreview" class="gemini-preview" role="status">
                  <h4>Örnek taslak</h4>
                  <dl>
                    <div><dt>Model</dt><dd>{{ sharedGeminiPreview.model }}</dd></div>
                    <div><dt>SEO başlığı</dt><dd>{{ sharedGeminiPreview.title }}</dd></div>
                    <div><dt>Meta açıklama</dt><dd>{{ sharedGeminiPreview.description }}</dd></div>
                  </dl>
                </div>
              </div>
              <details v-if="sharedGeminiCanTest" class="settings-disclosure inside-card">
                <summary><Icon name="settings" :size="16" /> <span>Anahtar ve üretim araçları</span><Icon class="disclosure-arrow" name="arrowRight" :size="15" /></summary>
                <div class="disclosure-content css-row">
                  <button v-if="sharedGeminiRole === 'owner' && store.settings?.gemini_api_key.trim()" class="ghost" type="button"
                          :disabled="!sharedGeminiReady || !!sharedGeminiBusy" @click="checkSharedGemini('reuse')">
                    {{ sharedGeminiBusy === "reuse" ? "Doğrulanıyor…" : "Cihazdaki anahtarı ekibe kaydet" }}
                  </button>
                  <button class="ghost" type="button" :disabled="!sharedGeminiReady || !!sharedGeminiBusy" @click="checkSharedGemini('preview')">
                    <Icon name="sparkles" :size="14" />
                    {{ sharedGeminiBusy === "preview" ? "Üretiliyor…" : "Ortak bağlantıyla örnek üret" }}
                  </button>
                </div>
              </details>
            </article>

            <details class="settings-disclosure" :open="!teamWorkspace">
              <summary><Icon name="link" :size="16" /> <span>{{ teamWorkspace ? "Bu cihazın Gemini anahtarı" : "Gemini bağlantısı" }}</span><Icon class="disclosure-arrow" name="arrowRight" :size="15" /></summary>
              <div class="disclosure-content">
                <label class="lbl" for="device-gemini-key">Gemini API anahtarı</label>
                <p v-if="teamWorkspace" class="zhint">Bu anahtar, ürün ve mağaza sayfası üretimi ile Asistan ve halef önerilerinde doğrudan Gemini’ye bağlanır.</p>
                <div class="input-row">
                  <div class="key-wrap">
                    <input id="device-gemini-key" v-model="geminiKey" class="fx inp" :type="showKey ? 'text' : 'password'"
                           autocomplete="off" spellcheck="false" placeholder="AIza…" @change="persist" />
                    <button class="eye" type="button" :aria-pressed="showKey" :aria-label="showKey ? 'Anahtarı gizle' : 'Anahtarı göster'" @click="showKey = !showKey">
                      <Icon name="eye" :size="15" />
                    </button>
                  </div>
                  <button class="ghost" @click="testKey">Bağlantıyı test et</button>
                </div>
                <p v-if="keyHint" class="fhint" role="status" :class="{ success: keyOk, error: !keyOk }">{{ keyHint }}</p>
              </div>
            </details>

            <details class="settings-disclosure">
              <summary><Icon name="clipboardList" :size="16" /> <span>Model sırası</span><Icon class="disclosure-arrow" name="arrowRight" :size="15" /></summary>
              <div class="disclosure-content spaced-content">
                <div class="settings-actions">
                  <p class="zhint">Bir model kota sınırına ulaşırsa uygulama sıradaki modeli dener.</p>
                  <button class="ghost" :disabled="modelYukleniyor" @click="modelleriGetir">
                    <Icon name="refresh" :size="14" :class="{ spin: modelYukleniyor }" />
                    {{ modelYukleniyor ? "Getiriliyor…" : "Modelleri getir" }}
                  </button>
                </div>
                <p v-if="modelHint" class="fhint" role="status" :class="{ error: modelHataMi }">{{ modelHint }}</p>

                <section v-for="z in zincirler" :key="z.ad" class="model-group">
                  <h4>{{ z.baslik }}</h4>
                  <p class="zhint">{{ z.aciklama }}</p>
                  <div v-for="(m, i) in z.liste" :key="m" class="m-sat">
                    <span class="m-sira">{{ i + 1 }}</span>
                    <span class="m-ad">{{ m }}</span>
                    <span v-if="denenen === m" class="m-not">Deneniyor…</span>
                    <span v-else-if="deneme[m]" class="m-not" :class="{ success: deneme[m]!.ok, error: !deneme[m]!.ok }">{{ deneme[m]!.metin }}</span>
                    <div class="model-actions">
                      <button class="m-dug" title="Yukarı taşı" :aria-label="m + ' modelini yukarı taşı'" :disabled="i === 0" @click="tasi(z, i, -1)">↑</button>
                      <button class="m-dug" title="Aşağı taşı" :aria-label="m + ' modelini aşağı taşı'" :disabled="i === z.liste.length - 1" @click="tasi(z, i, 1)">↓</button>
                      <button class="m-dug" title="Bir Gemini isteği ile modeli dene" :disabled="!!denenen" @click="dene(m)">Dene</button>
                      <button class="m-dug sil" title="Zincirden çıkar" :aria-label="m + ' modelini çıkar'" @click="cikar(z, i)">×</button>
                    </div>
                  </div>
                  <div class="m-ekle">
                    <select v-model="z.secim" class="fx inp" :aria-label="z.baslik + ' için model seç'">
                      <option value="">{{ modeller.length ? "Model seç…" : "Önce modelleri getirin" }}</option>
                      <option v-for="m in modeller.filter((model) => !z.liste.includes(model))" :key="m" :value="m">{{ m }}</option>
                    </select>
                    <button class="ghost" :disabled="!z.secim" @click="ekle(z)">Ekle</button>
                    <button class="ghost" @click="varsayilana(z)">Varsayılana dön</button>
                  </div>
                </section>

                <div class="settings-actions">
                  <p class="zhint">{{ zincirKirli ? "Kaydedilmemiş değişiklik var." : "Boş zincirlerde varsayılan model sırası kullanılır." }}</p>
                  <button class="solid" :disabled="!zincirKirli" @click="zincirleriKaydet">Model sırasını kaydet</button>
                </div>
              </div>
            </details>

            <details class="settings-disclosure">
              <summary><Icon name="chartLine" :size="16" /> <span>Gemini kullanımı</span><Icon class="disclosure-arrow" name="arrowRight" :size="15" /></summary>
              <div class="disclosure-content spaced-content">
                <p v-if="!kullanim?.bugun.length" class="zhint">Bugün henüz istek gönderilmedi.</p>
                <div v-else>
                  <div v-for="m in kullanim.bugun" :key="m.model" class="k-sat">
                    <span class="k-ad">{{ m.model }}</span>
                    <span class="k-say">{{ m.istek }} istek</span>
                    <span v-if="m.kota_hatasi" class="k-kota">{{ m.kota_hatasi }} kota hatası</span>
                  </div>
                </div>
                <div v-if="kullanim?.gunler.length">
                  <h4>Son 14 gün</h4>
                  <div class="g-grafik">
                    <div v-for="g in kullanim.gunler" :key="g.gun" class="g-sut" :title="g.gun + ' · ' + g.istek + ' istek · ' + g.kota_hatasi + ' kota hatası'">
                      <div class="g-dolgu" :style="{ height: Math.max(4, (g.istek / grafikTavan) * 100) + '%' }">
                        <div v-if="g.kota_hatasi && g.istek" class="g-kota" :style="{ height: ((g.kota_hatasi / g.istek) * 100) + '%' }"></div>
                      </div>
                      <span class="g-etiket">{{ g.gun.slice(8) }}</span>
                    </div>
                  </div>
                  <p class="fhint">{{ kullanim.uretim }} üretim · üretim başına {{ ondalik(kullanim.uretim_basina_istek) }} istek</p>
                </div>
                <p class="zhint">Sayaç bu uygulamanın isteklerini {{ kullanim?.gun_siniri || "yerel saat" }} ile gösterir. Google kotası Pasifik saatine göre sıfırlanır.</p>
              </div>
            </details>
          </section>

          <section v-show="activeSection === 'workflow'" id="settings-workflow" class="settings-panel" aria-labelledby="settings-nav-workflow">
            <form class="workflow-form" @submit.prevent="saveWorkflow">
              <fieldset class="workflow-editable" :disabled="!savedWorkflow || workflowSaving">
                <article class="card">
                  <header class="card-head workflow-card-head">
                    <span class="settings-row-icon"><Icon name="fileEdit" :size="17" aria-hidden="true" /></span>
                    <div>
                      <h3 class="ch-title">Teklifler</h3>
                      <p class="ch-sub">Yeni tekliflerin varsayılanları ve teklif belgesinde görünen bilgiler.</p>
                    </div>
                  </header>
                  <div class="card-body">
                    <div class="workflow-quote-fields">
                      <div>
                        <label class="lbl" for="quote-seller">Belgedeki firma adı</label>
                        <input id="quote-seller" v-model="teklifSatici" class="inp fx" placeholder="Örn. Kurumsal IT" />
                      </div>
                      <div>
                        <label class="lbl" for="quote-validity">Geçerlilik (gün)</label>
                        <input id="quote-validity" v-model.number="teklifGun" class="inp fx" type="number" min="1" max="365" required />
                      </div>
                      <div>
                        <label class="lbl" for="quote-tax">Elle girilen KDV (%)</label>
                        <input id="quote-tax" v-model.number="teklifKdv" class="inp fx" type="number" min="0" max="100" required aria-describedby="quote-tax-note" />
                      </div>
                    </div>
                    <p id="quote-tax-note" class="zhint">Katalog kalemleri ürünün kendi KDV oranını kullanır.</p>
                    <div>
                      <label class="lbl" for="quote-footer">Belge alt notu</label>
                      <textarea id="quote-footer" v-model="teklifDipnot" class="inp fx om-scroll workflow-note"
                                rows="4" placeholder="Ödeme koşulu, teslim süresi, garanti…"></textarea>
                    </div>
                  </div>
                </article>

                <article class="card">
                  <header class="card-head workflow-card-head">
                    <span class="settings-row-icon"><Icon name="sun" :size="17" aria-hidden="true" /></span>
                    <div>
                      <h3 class="ch-title">Bugün ekranı</h3>
                      <p class="ch-sub">Çalışma süreleri ve müşteri hatırlatmaları.</p>
                    </div>
                  </header>
                  <div class="workflow-today">
                    <section class="workflow-row" aria-labelledby="workflow-focus-title">
                      <div>
                        <h4 id="workflow-focus-title">Odak seansı</h4>
                        <p class="zhint">Yeni seansların çalışma ve mola süreleri.</p>
                      </div>
                      <div class="workflow-focus-fields">
                        <div>
                          <label class="lbl" for="focus-duration">Çalışma (dk.)</label>
                          <input id="focus-duration" v-model.number="seansDk" class="inp fx" type="number" min="5" max="90" required />
                        </div>
                        <div>
                          <label class="lbl" for="break-duration">Mola (dk.)</label>
                          <input id="break-duration" v-model.number="molaDk" class="inp fx" type="number" min="1" max="30" required />
                        </div>
                      </div>
                      <details class="workflow-measurements">
                        <summary><Icon name="clock" :size="14" aria-hidden="true" /> Süre ölçümleri <Icon name="arrowRight" :size="13" class="disclosure-arrow" aria-hidden="true" /></summary>
                        <div v-if="kalibrasyon.length" class="kal">
                          <div v-for="k in kalibrasyon" :key="k.bucket" class="kal-row">
                            <span class="kk">{{ BUCKET_LABEL[k.bucket] }}</span>
                            <span class="ks">{{ k.samples }} ölçüm</span>
                            <span class="kv">{{ k.minutes === null ? "Veri bekleniyor" : k.minutes + " dk." }}</span>
                          </div>
                        </div>
                        <p v-else class="zhint">Bir iş türünde 5 iş tamamlanınca süre ölçümü görünür.</p>
                      </details>
                    </section>

                    <section class="workflow-row" aria-labelledby="workflow-reminder-title">
                      <div>
                        <h4 id="workflow-reminder-title">Müşteri hatırlatması</h4>
                        <p class="zhint">Sonraki adım tarihi olmayan müşteriler, belirlediğin süre boyunca temas kurulmadığında Bugün listesine düşer.</p>
                      </div>
                      <label class="workflow-switch">
                        <input id="contact-reminder" v-model="reminderEnabled" type="checkbox" role="switch" aria-labelledby="workflow-reminder-title" />
                        <span>{{ reminderEnabled ? "Açık" : "Kapalı" }}</span>
                      </label>
                      <div v-if="reminderEnabled" class="workflow-reminder-fields">
                        <div>
                          <label class="lbl" for="contact-inactivity">Temassız geçen gün</label>
                          <input id="contact-inactivity" v-model.number="sessizGun" class="inp fx" type="number" min="1" max="365" required />
                        </div>
                        <p v-if="sessizlik.suggestion !== null" class="zhint">
                          {{ sessizlik.sample_contacts }} kişinin temas geçmişine göre
                          <button type="button" class="text-button" @click="sessizGun = sessizlik.suggestion!">{{ sessizlik.suggestion }} günü kullan</button>
                        </p>
                      </div>
                    </section>
                  </div>
                </article>
              </fieldset>

              <footer class="workflow-save-bar" :class="{ 'is-pending': workflowDirty || workflowSaving || workflowMessage }">
                <p class="zhint" role="status" :class="{ error: workflowError, success: workflowMessage && !workflowError }">
                  {{ workflowMessage || (workflowDirty && !workflowSaving ? "Kaydedilmemiş değişiklikler" : "") }}
                </p>
                <button class="solid" type="submit" :disabled="!workflowDirty || workflowSaving">
                  <Icon :name="workflowSaving ? 'refresh' : 'check'" :size="15" :class="{ spin: workflowSaving }" aria-hidden="true" />
                  {{ workflowSaving ? "Kaydediliyor…" : "Değişiklikleri kaydet" }}
                </button>
              </footer>
            </form>
          </section>

          <section v-show="activeSection === 'backup'" id="settings-backup" class="settings-panel" aria-labelledby="settings-nav-backup">
            <article class="card">
              <header class="card-head">
                <div><h3 class="ch-title">Yerel veritabanı</h3><p class="ch-sub">Bu cihazdaki verileri bir dosyaya kaydedin veya yedekten geri yükleyin.</p></div>
              </header>
              <div class="settings-list">
                <div class="settings-row">
                  <span class="settings-row-icon"><Icon name="download" :size="17" /></span>
                  <div class="settings-row-text"><strong>Yedek al</strong><span>Son yedek · {{ lastBackup() }}</span></div>
                  <form class="row-actions" @submit.prevent="doExport(backupFormat)">
                    <select v-model="backupFormat" class="inp fx format-select" aria-label="Yedek dosyası türü">
                      <option value="db">SQLite (.db)</option>
                      <option value="json">JSON (.json)</option>
                    </select>
                    <button class="solid" type="submit">Dışa aktar</button>
                  </form>
                </div>
                <div class="settings-row">
                  <span class="settings-row-icon"><Icon name="upload" :size="17" /></span>
                  <div class="settings-row-text"><strong>Yedekten geri yükle</strong><span>{{ importHint }}</span></div>
                  <button class="ghost" @click="chooseBackup">Dosya seç</button>
                </div>
              </div>
              <p class="card-note"><Icon name="info" :size="15" /> Yedekler müşteri iletişim bilgilerini ve görüşme notlarını içerir.</p>
            </article>

            <article class="card">
              <header class="card-head"><div><h3 class="ch-title">Çalışma alanına aktarım</h3></div></header>
              <div class="settings-list">
                <div class="settings-row">
                  <span class="settings-row-icon"><Icon name="database" :size="17" /></span>
                  <div class="settings-row-text"><strong>Müşteri ve teklifler</strong><span>Yerel veritabanından veya bir SQLite yedeğinden.</span></div>
                  <button class="ghost" type="button" @click="showTeamBackup = true">Supabase’e aktar</button>
                </div>
                <div class="settings-row">
                  <span class="settings-row-icon"><Icon name="search" :size="17" /></span>
                  <div class="settings-row-text"><strong>Ürün SEO yedeği</strong><span>Ürün taslaklarını ve geçmişini SKU bazında inceleyin.</span></div>
                  <button class="ghost" type="button" @click="showSeoBackup = true">Yedeği karşılaştır</button>
                </div>
              </div>
            </article>
          </section>

          <section v-show="activeSection === 'maintenance'" id="settings-maintenance" class="settings-panel" aria-labelledby="settings-nav-maintenance">
            <article class="card">
              <header class="card-head">
                <div><h3 class="ch-title">Bakım kontrolü</h3><p class="ch-sub">Bağlantıların durumunu ve son veri güncellemelerini inceleyin.</p></div>
                <button class="ghost" type="button" @click="healthPanel?.kontrolEt()"><Icon name="refresh" :size="14" /> Yeniden denetle</button>
              </header>
              <div class="card-body">
                <HealthPanel v-if="maintenanceOpened" ref="healthPanel" compact settings-navigation @open-section="openFromHealth" />
              </div>
            </article>
            <article class="card">
              <header class="card-head"><div><h3 class="ch-title">Uygulama ve kurulum</h3></div></header>
              <div class="settings-list">
                <div class="settings-row">
                  <span class="settings-row-icon"><Icon name="download" :size="17" /></span>
                  <div class="settings-row-text"><strong>Inside Manager <span class="settings-version">v{{ store.appVersion || "—" }}</span></strong><span>Uygulama açılışta yeni sürümleri denetler.</span></div>
                  <button class="ghost" :disabled="store.updateChecking || store.updating" @click="store.checkUpdate(false)">
                    <Icon name="refresh" :size="14" :class="{ spin: store.updateChecking }" />
                    {{ store.updateChecking ? "Denetleniyor…" : "Güncellemeyi denetle" }}
                  </button>
                </div>
                <div class="settings-row">
                  <span class="settings-row-icon"><Icon name="settings" :size="17" /></span>
                  <div class="settings-row-text"><strong>Kurulum sihirbazı</strong><span>Bağlantıları adım adım yapılandırın.</span></div>
                  <button class="ghost" @click="store.openSetup()">Sihirbazı aç</button>
                </div>
              </div>
            </article>
          </section>
        </div>
      </div>
    </div>

    <dialog ref="restoreDialog" class="restore-dialog" aria-labelledby="restore-title"
            @close="restorePath = ''" @cancel="restoreBusy && $event.preventDefault()">
      <header class="card-head">
        <div><h2 id="restore-title" class="ch-title">Yedekten geri yükle</h2><p class="ch-sub">{{ restorePath.split(/[/\\]/).pop() }}</p></div>
      </header>
      <div class="card-body">
        <p class="restore-warning"><Icon name="alert" :size="18" /> Seçilen yedek bu cihazdaki veritabanının üzerine yazılacak.</p>
        <div class="settings-actions">
          <button type="button" class="ghost" autofocus :disabled="restoreBusy" @click="restoreDialog?.close()">Vazgeç</button>
          <button type="button" class="solid destructive" :disabled="restoreBusy" @click="restoreBackup">{{ restoreBusy ? "Geri yükleniyor…" : "Geri yükle" }}</button>
        </div>
      </div>
    </dialog>

    <TeamBackupModal
      v-if="showTeamBackup"
      :open="showTeamBackup"
      @close="showTeamBackup = false"
      @connect="showTeamBackup = false; store.page = 'team'"
    />
    <SeoBackupPreview v-if="showSeoBackup" @close="showSeoBackup = false" />

    <!-- GSC kurulum rehberi (animasyonlu modal) -->
    <Transition name="guide">
      <div v-if="showGuide" class="guide-overlay" @click.self="showGuide = false">
        <div class="guide-modal om-scroll" role="dialog" aria-label="GSC kurulum rehberi">
          <header class="guide-head">
            <div class="gh-title">
              <div class="icon-badge"><Icon name="search" :size="15" /></div>
              Search Console'a nasıl bağlanırım?
            </div>
            <button class="close" title="Kapat" @click="showGuide = false">
              <Icon name="x" :size="16" :stroke-width="2.2" />
            </button>
          </header>
          <div class="guide-body">
            <p class="guide-intro">Tek seferlik kurulum. Zaten bir service-account'un varsa 5. adıma geç.</p>
            <ol class="steps">
              <li v-for="(step, i) in guideSteps" :key="i" class="step">
                <div class="step-num">{{ i + 1 }}</div>
                <div class="step-main">
                  <div class="step-t">{{ step.t }}</div>
                  <div class="step-s">{{ step.s }}</div>
                  <button v-if="step.url" class="step-link" @click="openGuideLink(step.url)">
                    <Icon name="external" :size="12" /> {{ step.urlLabel }}
                  </button>
                </div>
              </li>
            </ol>
            <div class="warn guide-warn">
              <Icon name="info" :size="13" />
              JSON dosyası özel anahtar içerir; yalnızca yerel veritabanında saklanır, hiçbir yere gönderilmez.
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.settings {
  container: settings / inline-size;
  flex: 1;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: var(--c-bg);
  color: var(--c-text);
}
.settings-shell {
  display: grid;
  grid-template-columns: 208px minmax(0, 1fr);
  height: 100%;
  min-height: 0;
}
.settings-nav {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  min-height: 0;
  overflow-y: auto;
  padding: 22px 12px;
  border-right: 1px solid var(--c-border);
  background: var(--c-list);
}
.settings-nav-button {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: none;
  min-height: 42px;
  padding: 8px 11px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--c-mid);
  cursor: pointer;
  text-align: left;
  font-size: 13px;
  font-weight: 570;
}
.settings-nav-button :is(svg, bl-icon) { flex: none; }
.settings-nav-button:hover { background: var(--c-hover); color: var(--c-text); }
.settings-nav-button.active {
  background: var(--accent-tint);
  color: var(--badge-bekliyor-c);
  font-weight: 640;
}
.settings-content {
  min-height: 0;
  min-width: 0;
  overflow: auto;
}
.settings-layout {
  width: 100%;
  max-width: 1016px;
  margin-inline: auto;
  padding: 24px clamp(16px, 3cqi, 40px) 32px;
}
.settings-heading { margin-bottom: 22px; }
.settings-heading h2 {
  margin: 0;
  width: fit-content;
  font-size: 26px;
  font-weight: 660;
  letter-spacing: -0.025em;
  line-height: 1.18;
}
.settings-heading p {
  margin: 6px 0 0;
  color: var(--c-mid);
  font-size: 13px;
  line-height: 1.45;
}
.settings-panel {
  display: grid;
  gap: 12px;
  animation: settings-appear var(--slide-duration) var(--slide-easing);
}
@keyframes settings-appear {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}
.card, .settings-disclosure {
  min-width: 0;
  border: 1px solid var(--c-border);
  border-radius: 12px;
  background: var(--c-card);
}
.card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px 16px;
  flex-wrap: wrap;
  padding: 14px 16px;
  border-bottom: 1px solid var(--c-border-soft);
}
.card-head > div { min-width: 0; }
.ch-title { margin: 0; font-size: 15px; font-weight: 650; line-height: 1.35; }
.ch-sub { margin: 3px 0 0; color: var(--c-mid); font-size: 12px; line-height: 1.45; }
.card-body {
  display: grid;
  gap: 12px;
  padding: 15px 16px;
  min-width: 0;
}
.card-body:empty { display: none; }
.settings-pill {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 999px;
  color: var(--c-mid);
  background: var(--c-chip);
  font-size: 11.5px;
  font-weight: 570;
}
.settings-pill :is(svg, bl-icon) { color: var(--green); }
.settings-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
}
.settings-actions, .row-actions, .css-row, .input-row, .model-actions, .sa-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.settings-actions, .row-actions, .css-row, .input-row, .sa-actions { flex-wrap: wrap; }
.settings-actions { justify-content: flex-end; gap: 8px 16px; }
.settings-actions > .zhint { flex: 1 1 220px; }

.workflow-form { container: workflow / inline-size; min-width: 0; }
.workflow-editable { display: grid; gap: 12px; min-inline-size: 0; padding: 0; margin: 0; border: 0; }
.workflow-card-head { justify-content: start; flex-wrap: nowrap; gap: 12px; }
.workflow-quote-fields {
  display: grid;
  grid-template-columns: minmax(0, 1.7fr) repeat(2, minmax(0, 1fr));
  align-items: end;
  gap: 10px 14px;
}
textarea.workflow-note { min-height: 106px; line-height: 1.5; }
.workflow-today { padding-inline: 16px; }
.workflow-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: 8px 18px;
  padding-block: 13px;
}
.workflow-row + .workflow-row { border-top: 1px solid var(--c-border-soft); }
.workflow-row h4 { margin-bottom: 3px; }
.workflow-focus-fields { display: grid; grid-template-columns: repeat(2, 112px); gap: 8px 10px; }
.workflow-measurements, .workflow-reminder-fields { grid-column: 1 / -1; }
.workflow-measurements > summary {
  display: flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  padding: 4px 0;
  color: var(--badge-bekliyor-c);
  font-size: 12px;
  font-weight: 590;
  cursor: pointer;
  list-style: none;
}
.workflow-measurements > summary::-webkit-details-marker { display: none; }
.workflow-measurements[open] .disclosure-arrow { transform: rotate(90deg); }
.workflow-measurements > .zhint { margin-top: 6px; }
.workflow-reminder-fields { display: flex; align-items: end; flex-wrap: wrap; gap: 8px 16px; }
.workflow-reminder-fields > div { width: 134px; }
.workflow-reminder-fields .zhint { padding-bottom: 7px; }
.workflow-switch { display: inline-flex; align-items: center; gap: 8px; justify-self: end; cursor: pointer; }
.workflow-switch > span { min-width: 34px; font-size: 12px; color: var(--c-mid); }
.workflow-switch input {
  appearance: none;
  position: relative;
  width: 34px;
  height: 20px;
  margin: 0;
  border: 1px solid var(--c-border);
  border-radius: 999px;
  background: var(--c-track);
  cursor: pointer;
}
.workflow-switch input::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: white;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
  transition: transform var(--slide-duration) var(--slide-easing);
}
.workflow-switch input:checked { border-color: var(--accent); background: var(--accent); }
.workflow-switch input:checked::after { transform: translateX(14px); }
.workflow-switch input:focus-visible { outline: 2px solid var(--badge-bekliyor-c); outline-offset: 2px; }
.workflow-save-bar {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding-block: 10px;
  background: var(--c-bg);
}
.workflow-save-bar.is-pending { position: sticky; z-index: 1; bottom: 0; }
.workflow-save-bar .zhint { flex: 1 1 160px; }
.workflow-save-bar .zhint:empty { display: none; }
@container workflow (max-width: 550px) {
  .workflow-quote-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .workflow-quote-fields > :first-child { grid-column: 1 / -1; }
  .workflow-focus-fields { grid-row: 2; grid-column: 1 / -1; }
}
@container workflow (max-width: 320px) {
  .workflow-focus-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

.settings-disclosure > summary {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) 15px;
  align-items: center;
  gap: 10px;
  min-height: 46px;
  padding: 10px 16px;
  border-radius: 11px;
  color: var(--c-text);
  cursor: pointer;
  list-style: none;
  font-size: 13px;
  font-weight: 610;
}
.settings-disclosure > summary::-webkit-details-marker { display: none; }
.settings-disclosure > summary:hover { background: var(--c-hover); }
.settings-disclosure > summary > :is(svg, bl-icon) { color: var(--c-mid); }
.settings-disclosure[open] > summary { border-radius: 11px 11px 0 0; }
.settings-disclosure .disclosure-arrow {
  transition: transform var(--slide-duration) var(--slide-easing);
}
.settings-disclosure[open] .disclosure-arrow { transform: rotate(90deg); }
.settings-disclosure.inside-card {
  border: 0;
  border-top: 1px solid var(--c-border-soft);
  border-radius: 0 0 12px 12px;
  background: transparent;
}
.inside-card > summary { border-radius: 0 0 11px 11px; color: var(--c-mid); }
.inside-card[open] > summary { border-radius: 0; }
.disclosure-content { padding: 12px 16px 15px; border-top: 1px solid var(--c-border-soft); min-width: 0; }
.spaced-content { display: grid; gap: 14px; }
.follow-up-field { margin-top: 12px; }
h4 { margin: 0 0 5px; font-size: 13px; font-weight: 630; }

.lbl { display: block; margin-bottom: 5px; color: var(--c-mid); font-size: 12px; font-weight: 580; }
.inp {
  width: 100%;
  min-width: 0;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--c-border);
  border-radius: 8px;
  background: var(--c-input);
  color: var(--c-text);
  font: inherit;
  font-size: 13px;
}
textarea.inp { display: block; height: auto; min-height: 60px; resize: vertical; padding-block: 7px; }
.input-row > .inp:not(.country), .input-row > .key-wrap { flex: 1 1 160px; }
.country { width: 86px; }
.country { text-transform: lowercase; }
.country-hint, .zhint, .fhint { color: var(--c-mid); font-size: 12px; line-height: 1.45; }
.zhint, .fhint { margin: 0; overflow-wrap: anywhere; }
.fhint { margin-top: 6px; }
.success { color: var(--green); }
.error { color: var(--red); }
.key-wrap { position: relative; min-width: 0; }
.key-wrap .inp { padding-right: 40px; }
.eye {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 30px;
  height: 28px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--c-mid);
  cursor: pointer;
}
.eye:hover { background: var(--c-hover); }
.ghost, .solid, .m-dug {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  flex: none;
  min-height: 34px;
  max-width: 100%;
  padding: 5px 11px;
  border: 1px solid var(--c-border);
  border-radius: 8px;
  color: var(--c-text);
  background: var(--c-input);
  font-size: 12.5px;
  font-weight: 590;
  cursor: pointer;
}
.ghost:hover:not(:disabled), .m-dug:hover:not(:disabled) { background: var(--c-hover); }
.solid { background: var(--accent); border-color: var(--accent); color: white; }
.solid:hover:not(:disabled) { filter: brightness(1.08); }
.ghost:disabled, .solid:disabled, .m-dug:disabled { opacity: 0.45; cursor: not-allowed; }
.ghost.danger, .m-dug.sil { color: var(--red); }
.solid.destructive { background: #ba3429; border-color: #ba3429; }
.text-button { padding: 0; border: 0; background: transparent; color: var(--badge-bekliyor-c); font: inherit; font-weight: 630; cursor: pointer; }
.text-button:hover { text-decoration: underline; }
.settings :is(button, summary, select):focus-visible, .settings-heading h2:focus-visible {
  outline: 2px solid var(--badge-bekliyor-c);
  outline-offset: 2px;
}
.sa-loaded {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 8px 10px;
  border: 1px solid var(--c-border);
  border-radius: 8px;
  background: var(--c-input);
}
.sa-info { display: flex; align-items: center; gap: 7px; min-width: 0; }
.sa-info :is(svg, bl-icon) { flex: none; }
.sa-email { font-size: 12.5px; overflow-wrap: anywhere; }
.gemini-preview { padding: 10px 12px; border: 1px solid var(--c-border-soft); border-radius: 8px; background: var(--c-list); }
.gemini-preview dl { display: grid; gap: 7px; margin: 0; font-size: 12px; }
.gemini-preview dt { color: var(--c-mid); font-weight: 610; }
.gemini-preview dd { margin: 2px 0 0; overflow-wrap: anywhere; }
.model-group { padding: 12px 0; border-block: 1px solid var(--c-border-soft); min-width: 0; }
.model-group + .model-group { border-top: 0; padding-top: 0; }
.m-sat, .k-sat {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 8px;
  min-width: 0;
  margin-top: 6px;
  font-size: 12px;
}
.m-sira { color: var(--c-mid); font-variant-numeric: tabular-nums; }
.m-ad, .k-ad { flex: 1 1 110px; min-width: 0; overflow-wrap: anywhere; font-weight: 620; }
.m-not { flex: 1 1 115px; overflow-wrap: anywhere; }
.model-actions { gap: 4px; }
.m-dug { min-width: 28px; min-height: 28px; padding: 2px 6px; }
.m-ekle { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
.m-ekle .inp { flex: 1 1 140px; }
.k-sat { justify-content: space-between; }
.k-say { color: var(--c-mid); font-variant-numeric: tabular-nums; }
.k-kota { color: var(--red); }
.g-grafik { display: flex; height: 86px; align-items: flex-end; gap: 4px; margin-top: 10px; }
.g-sut { position: relative; flex: 1; min-width: 0; height: 100%; display: flex; align-items: flex-end; padding-bottom: 15px; }
.g-dolgu { width: 100%; overflow: hidden; border-radius: 4px 4px 0 0; background: var(--accent); display: flex; align-items: flex-start; }
.g-kota { width: 100%; background: var(--red); }
.g-etiket { position: absolute; inset: auto 0 0; color: var(--c-mid); font-size: 10px; text-align: center; }
.env-tablo, .kal { margin-top: 9px; }
.env-sat, .kal-row { display: grid; align-items: center; gap: 6px; padding: 7px 0; border-bottom: 1px solid var(--c-border-soft); font-size: 12px; }
.env-sat { grid-template-columns: minmax(65px, 1fr) repeat(3, minmax(0, 86px)); }
.kal-row { grid-template-columns: minmax(54px, 1fr) auto minmax(50px, auto); }
.env-sat > :not(:first-child) { text-align: right; }
.env-bas, .ks, .kv { color: var(--c-mid); }
.env-say, .env-eksik, .kv { font-variant-numeric: tabular-nums; }
.env-eksik.var { color: var(--red); font-weight: 620; }
.css-block {
  max-height: 260px;
  margin: 10px 0 0;
  padding: 10px 12px;
  overflow: auto;
  border: 1px solid var(--c-border);
  border-radius: 8px;
  background: var(--c-input);
  font: 11.5px/1.6 ui-monospace, Consolas, monospace;
}
.disclosure-content > .zhint + .css-row { margin-top: 9px; }
.settings-list { padding: 0 16px; }
.settings-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 11px;
  padding: 10px 0;
  min-width: 0;
}
.settings-row + .settings-row { border-top: 1px solid var(--c-border-soft); }
.settings-row-icon { display: grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 8px; color: var(--badge-bekliyor-c); background: var(--accent-tint); }
.settings-row-text { flex: 1 1 145px; min-width: 0; display: grid; gap: 2px; }
.settings-row-text strong { font-size: 13px; font-weight: 630; }
.settings-row-text > span, .settings-version { color: var(--c-mid); font-size: 12px; }
.format-select { width: auto; min-height: 34px; }
.card-note, .restore-warning {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
}
.card-note { padding: 9px 16px 11px; border-top: 1px solid var(--c-border-soft); color: var(--c-mid); }
.card-note :is(svg, bl-icon), .restore-warning :is(svg, bl-icon) { flex: none; }
.restore-warning { color: var(--c-text); }
.restore-warning :is(svg, bl-icon) { color: var(--red); }
.restore-dialog {
  width: min(462px, calc(100% - 32px));
  padding: 0;
  border: 1px solid var(--c-border);
  border-radius: 14px;
  background: var(--c-card);
  color: var(--c-text);
  box-shadow: 0 16px 45px var(--heavy-shadow);
}
.restore-dialog::backdrop { background: var(--overlay-bg); backdrop-filter: blur(4px); }
.restore-dialog .ch-sub { overflow-wrap: anywhere; }
.restore-dialog .card-body { gap: 18px; }

@container settings (max-width: 840px) {
  .settings-shell { grid-template-columns: 176px minmax(0, 1fr); }
}
@container settings (max-width: 710px) {
  .settings-shell { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .settings-nav {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    padding: 7px 12px;
    border-right: 0;
    border-bottom: 1px solid var(--c-border);
  }
  .settings-nav-button { min-height: 38px; }
  .settings-layout { padding-top: 17px; }
}
@container settings (max-width: 440px) {
  .settings-nav { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .settings-fields { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .settings-panel { animation: none; }
  .settings-disclosure .disclosure-arrow { transition: none; }
  .workflow-switch input::after { transition: none; }
}

/* GSC rehber modalı */
.guide-overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--overlay-bg);
  backdrop-filter: saturate(1.1) blur(3px);
}
.guide-modal {
  width: 520px;
  max-width: 100%;
  max-height: 86vh;
  overflow-y: auto;
  background: var(--c-card);
  border: 1px solid var(--c-border);
  border-radius: 16px;
  box-shadow: 0 24px 60px var(--heavy-shadow);
}
.guide-head {
  position: sticky;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 18px;
  background: var(--c-card);
  border-bottom: 1px solid var(--c-border-soft);
}
.gh-title {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 14.5px;
  font-weight: 650;
  color: var(--c-text);
  letter-spacing: -0.01em;
}
/* Global `.icon-badge` 30px; Ayarlar başlıkları bir tık küçük duruyor. Yalnızca ölçü farkı. */
.icon-badge {
  width: 28px;
  height: 28px;
  border-radius: 8px;
}
.close {
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--c-soft);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}
.close:hover {
  background: var(--c-hover);
  color: var(--c-text);
}
.guide-body {
  padding: 18px;
}
.guide-intro {
  margin: 0 0 14px;
  font-size: 12.5px;
  color: var(--c-soft);
}
.steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.step {
  display: flex;
  gap: 12px;
}
.step-num {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 999px;
  background: var(--accent-tint);
  color: var(--accent);
  font-size: 12px;
  font-weight: 680;
  display: flex;
  align-items: center;
  justify-content: center;
}
.step-main {
  min-width: 0;
}
.step-t {
  font-size: 13px;
  font-weight: 600;
  color: var(--c-text);
}
.step-s {
  font-size: 12px;
  color: var(--c-soft);
  margin-top: 3px;
  line-height: 1.5;
}
.step-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 7px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--c-border);
  border-radius: 7px;
  background: var(--c-input);
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 560;
  cursor: pointer;
}
.step-link:hover {
  border-color: var(--accent);
}
/* Gerçek uyarı kutusu — arka plan/kenarlık artık global `.warn`dan geliyor,
   burada yalnızca geometri farkı kalıyor. */
.guide-warn {
  margin-top: 18px;
  padding: 10px 12px;
  border-radius: 9px;
}

/* modal animasyonu (Apple hissi: fade + hafif ölçek) */
.guide-enter-active,
.guide-leave-active {
  transition: opacity 0.24s ease;
}
.guide-enter-from,
.guide-leave-to {
  opacity: 0;
}
.guide-enter-active .guide-modal,
.guide-leave-active .guide-modal {
  transition: transform 0.26s cubic-bezier(0.32, 0.72, 0, 1);
}
.guide-enter-from .guide-modal,
.guide-leave-to .guide-modal {
  transform: scale(0.96) translateY(8px);
}
@media (prefers-reduced-motion: reduce) {
  .guide-enter-active .guide-modal,
  .guide-leave-active .guide-modal {
    transition: none;
  }
  .guide-enter-from .guide-modal,
  .guide-leave-to .guide-modal {
    transform: none;
  }
}
</style>
