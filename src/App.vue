<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, watch, type Component } from "vue";
import { isTauri } from "@tauri-apps/api/core";
import { useStore } from "./store";
import { markTeamDisconnected, probeTeamConnection, resetTeamConnectionStatus, resolveTeamWorkspace, restoreTeamSession, teamAccessIssue, teamClient, teamConnectionRetry, teamProject, teamReachable, teamRestoring, teamSession, teamUser, teamWorkspace } from "./teamConnection";
import { contactSync, flushTeamContacts, teamContacts } from "./teamContacts";
import { flushTeamQuotes, resetTeamQuoteIndicators, teamQuoteQueue, teamQuotes } from "./teamQuotes";
import { refreshTeamCatalog } from "./teamCatalog";
import { flushTeamProductSeo, teamSeoSync } from "./teamProductSeo";
import { flushTeamGsc, flushTeamGscSnapshots, teamGscMode, teamMeasurementScope, teamOutcomeInputs } from "./teamGsc";
import { flushGscReports } from "./teamGscReport";
import { flushTeamIdeasoftReceipts } from "./teamIdeasoft";
import { flushTeamStorePages } from "./teamStorePages";
import { autoSyncSales } from "./teamSales";
import { flushTeamToday, teamTodayMode, teamTodayScope, teamTodaySync } from "./teamToday";
import { KIND_BY_PAGE } from "./catalog";
import { NAV, subOf, titleOf, TOOL_PAGES, type Page } from "./navigation";
import Sidebar from "./components/Sidebar.vue";
import StartupIntro from "./components/StartupIntro.vue";
import ProductsPage from "./components/ProductsPage.vue";
import ContactsPage from "./components/contacts/ContactsPage.vue";
// Faz İ2: kategori · marka · içerik ekranlarının ÜÇÜ de bu bileşen. Kayıt üç satır,
// bileşen bir tane — üç kopya ekran bu projede beş kez sapmış bir desendi.
import CatalogPage from "./components/catalog/CatalogPage.vue";
import QuotesPage from "./components/quotes/QuotesPage.vue";
import SalesPage from "./components/sales/SalesPage.vue";
import DashboardPage from "./components/dashboard/DashboardPage.vue";
import ProfitPage from "./components/dashboard/ProfitPage.vue";
import SettingsPage from "./components/SettingsPage.vue";
// SEO araçları: her analiz kendi ekranında (v0.7.0). Hepsi TEK `opportunity_json`
// önbelleğinin dilimlerini okur — ekran başına GSC çağrısı yok.
import TodayPage from "./components/tools/TodayPage.vue";
import OverviewPage from "./components/tools/OverviewPage.vue";
import OpportunitiesPage from "./components/tools/OpportunitiesPage.vue";
import StrikingPage from "./components/tools/StrikingPage.vue";
import CannibalPage from "./components/tools/CannibalPage.vue";
import DecayPage from "./components/tools/DecayPage.vue";
import EolPage from "./components/tools/EolPage.vue";
import ContentGapPage from "./components/tools/ContentGapPage.vue";
import AssistantPage from "./components/tools/AssistantPage.vue";
import FocusBar from "./components/FocusBar.vue";
import SeoTabs from "./components/tools/SeoTabs.vue";
import FocusSummaryModal from "./components/FocusSummaryModal.vue";
import DailyReminder from "./components/DailyReminder.vue";
import UpdateModal from "./components/UpdateModal.vue";
import SetupWizard from "./components/SetupWizard.vue";
import StartupCheck from "./components/StartupCheck.vue";
import TeamSignIn from "./components/TeamSignIn.vue";
import TeamChatPanel from "./components/TeamChatPanel.vue";
import TeamPasswordDialog from "./components/TeamPasswordDialog.vue";
import { mustChangePassword } from "./teamMembers";
import { notify, registerNotifier } from "./notify";
import { teamChatProductShareKey } from "./teamChatProductShare";
import TeamChatPlayer from "./components/TeamChatPlayer.vue";
import type { YouTubeVideo } from "./teamChatLinks";
import { createTeamChatPip } from "./teamChatPip";
import TeamPage from "./components/TeamPage.vue";

const store = useStore();
const startupReady = ref(false);
const workspaceOpen = computed(() => startupReady.value && !!teamUser.value && !!teamWorkspace.value && !teamAccessIssue.value);
watch(workspaceOpen, (open) => { if (open) void store.init(); });
const teamPanelOpen = ref(false);
// Yöneticinin geçici parolayla açtığı hesap: oturum başına bir kez parola değişikliği önerilir.
const passwordPrompt = ref(false);
const passwordPrompted = new Set<string>();
watch([mustChangePassword, workspaceOpen, teamUser], ([required, open, user]) => {
  if (!required) passwordPrompt.value = false;
  else if (open && user && !passwordPrompted.has(user)) {
    passwordPrompted.add(user);
    passwordPrompt.value = true;
  }
}, { immediate: true });
const teamChatPanel = ref<InstanceType<typeof TeamChatPanel> | null>(null);
provide(teamChatProductShareKey, {
  recipient: computed(() => teamPanelOpen.value ? teamChatPanel.value?.productShareTarget ?? null : null),
  send: async (recipient, product) =>
    teamPanelOpen.value ? await teamChatPanel.value?.sendProductToConversation(recipient, product) ?? null : null,
});
const teamChatVideo = ref<YouTubeVideo | null>(null);
const teamChatVideoScope = computed(() => JSON.stringify([teamProject.value, teamUser.value, teamWorkspace.value]));
const desktop = isTauri();
const teamChatPip = createTeamChatPip();
const teamPanelPinned = ref(false);
const teamPanelButton = ref<HTMLButtonElement | null>(null);
const teamUnread = ref(0);
const teamNotice = ref<{ id: string; senderName: string } | null>(null);
const teamPanelLabel = computed(() => teamUnread.value ? `Ekip paneli · ${teamUnread.value} okunmamış mesaj` : "Ekip paneli");
let teamNoticeTimer: number | undefined;
let teamAudio: AudioContext | undefined;
let nextChimeAt = 0;

function enableTeamSound() {
  if (!workspaceOpen.value || typeof AudioContext === "undefined") return;
  try {
    const audio = teamAudio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume().catch(() => {});
  } catch { /* Görsel bildirim ses çıkışı olmasa da görünür. */ }
}

function playTeamSound() {
  if (!teamAudio) enableTeamSound();
  const audio = teamAudio;
  if (!audio || audio.state !== "running" || audio.currentTime < nextChimeAt) return;
  const start = audio.currentTime;
  nextChimeAt = start + 1.2;
  for (const [pitch, offset] of [[659.25, 0], [880, 0.095]]) {
    const at = start + offset;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.setValueAtTime(pitch, at);
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.075, at + 0.016);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
    tone.connect(volume);
    volume.connect(audio.destination);
    tone.onended = () => { tone.disconnect(); volume.disconnect(); };
    tone.start(at);
    tone.stop(at + 0.19);
  }
}

let closeTeamNotice: (() => void) | undefined;
function resetTeamNotice() {
  window.clearTimeout(teamNoticeTimer);
  teamNotice.value = null;
  closeTeamNotice?.();
  closeTeamNotice = undefined;
}

// store.toast() çağrıları Baklava bildirimi olarak gösterilir; her uyarı bir kez iletilir.
const notifier = ref<HTMLElement | null>(null);
let lastToast = -1;
watch(notifier, (element) => registerNotifier(element), { flush: "post" });
watch(() => store.toasts, (toasts) => {
  for (const toast of toasts) {
    if (toast.id <= lastToast) continue;
    lastToast = toast.id;
    notify(toast.text, toast.kind);
  }
}, { deep: true, flush: "post" });

function showTeamNotice(notice: { id: string; senderName: string }) {
  if (!workspaceOpen.value || teamNotice.value?.id === notice.id) return;
  window.clearTimeout(teamNoticeTimer);
  closeTeamNotice?.();
  teamNotice.value = notice;
  closeTeamNotice = notify(`${notice.senderName} yeni bir mesaj gönderdi.`, "info", {
    caption: "Yeni mesaj", icon: "message", duration: 6,
    action: teamPanelOpen.value ? undefined : { label: "Sohbeti aç", onClick: () => setTeamPanelOpen(true) },
  });
  teamNoticeTimer = window.setTimeout(() => { teamNotice.value = null; closeTeamNotice = undefined; }, 6000);
  try { playTeamSound(); } catch { /* Görsel bildirim bağımsız çalışır. */ }
}

watch([teamProject, teamUser, teamWorkspace, teamAccessIssue], () => {
  teamUnread.value = 0;
  teamChatVideo.value = null;
  if (desktop) void teamChatPip.reset().catch(() => {
    store.toast("Mini oynatıcı kapatılamadı.", "error");
  });
  resetTeamNotice();
}, { flush: "sync" });

watch(() => store.theme, (theme) => {
  if (desktop) void teamChatPip.setDarkTheme(theme === "dark").catch(() => {});
});

function playTeamChatVideo(video: YouTubeVideo) {
  if (!workspaceOpen.value) return;
  if (!desktop) {
    teamChatVideo.value = video;
    return;
  }
  const scope = teamChatVideoScope.value;
  void teamChatPip.open(video, store.theme === "dark").catch(() => {
    if (workspaceOpen.value && scope === teamChatVideoScope.value) {
      store.toast("Mini oynatıcı açılamadı. Tekrar deneyin.", "error");
    }
  });
}

function setTeamPanelOpen(open: boolean) {
  teamPanelOpen.value = open;
  if (!open) teamPanelButton.value?.focus();
}
/**
 * O an gösterilen sayfanın örneği. Kabuk sayfanın ne olduğunu bilmez; yalnızca
 * `focusSearch` gibi bir yeteneği varsa kullanır (ör. ⌘F). Yeni sayfalar da
 * isterlerse aynı adı dışa açarak kısayoldan yararlanabilir.
 */
const pageRef = ref<{ focusSearch?: () => void } | null>(null);
const pageSlidesBack = ref(false);

function removePreviousPage(_page: Element, done: () => void) {
  done();
}

/** navigation.ts'teki kayda karşılık gelen bileşenler. Yeni sayfa → buraya bir satır. */
const PAGES: Record<Page, Component> = {
  dashboard: DashboardPage,
  profit: ProfitPage,
  today: TodayPage,
  products: ProductsPage,
  categories: CatalogPage,
  brands: CatalogPage,
  blogs: CatalogPage,
  contacts: ContactsPage,
  quotes: QuotesPage,
  sales: SalesPage,
  overview: OverviewPage,
  opportunities: OpportunitiesPage,
  striking: StrikingPage,
  cannibal: CannibalPage,
  decay: DecayPage,
  eol: EolPage,
  contentgap: ContentGapPage,
  assistant: AssistantPage,
  settings: SettingsPage,
  team: TeamPage,
};

const isProducts = computed(() => store.page === "products");
const catalogSyncLabel = computed(() => {
  const shared = Boolean(teamUser.value && teamWorkspace.value);
  if (!store.syncing) return shared ? "Kataloğu Yenile" : "Manuel Güncelle";
  if (shared && store.catalogSyncPhase === "source") return "IdeaSoft’tan alınıyor…";
  if (shared && store.catalogSyncPhase === "apply") return "Ortak katalog yükleniyor…";
  if (shared && store.catalogSyncPhase === "cached") return "Yerel katalog yükleniyor…";
  return "Güncelleniyor…";
});
const pageTitle = computed(() => titleOf(store.page));
/**
 * Üst şerit alt metni. Sabit olanlar `navigation.ts`'te (kayıt tek yerde kalsın);
 * yalnızca ürün sayacı gibi DURUMA bağlı olanlar burada hesaplanıyor.
 */
const pageSub = computed(() => {
  if (isProducts.value) {
    return `${store.counts.tumu - store.counts.tamamlandi} ürün bekliyor · ${store.counts.tamamlandi} tamamlandı`;
  }
  return subOf(store.page);
});

// İş takibi: tamamlanan ürün oranı (meta + açıklama + teknik tablo hepsi işaretli).
const donePct = computed(() => {
  const total = store.allRows.length;
  return total ? Math.round((store.counts.tamamlandi / total) * 100) : 0;
});

function fmtSync(): string {
  if (!store.lastSync) return "henüz senkron yok";
  return store.lastSync.run_at.replace("T", " ").slice(0, 16);
}

function onKey(e: KeyboardEvent) {
  if (!workspaceOpen.value) return;
  const target = e.target instanceof HTMLElement ? e.target : null;
  if (target?.closest("#team-chat-panel, #team-chat-player")) return;
  const tag = target?.tagName.toLowerCase();
  const typing = tag === "input" || tag === "textarea";

  // ⌘/Ctrl + F → arama
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
    if (store.page === "products") {
      e.preventDefault();
      pageRef.value?.focusSearch?.();
    }
    return;
  }
  if (store.page !== "products") return;

  if (e.key === "ArrowDown") {
    e.preventDefault();
    store.navigate(1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    store.navigate(-1);
  } else if (!typing && (e.key === "g" || e.key === "G")) {
    e.preventDefault();
    if (!store.selectedSku) return;
    // ⇧G = açıklama üret, G = meta üret
    if (e.shiftKey) store.generateDetails();
    else store.generateMeta();
  } else if (!typing && (e.key === "d" || e.key === "D")) {
    e.preventDefault();
    if (store.selectedSku) store.toggleMetaDone();
  }
}

/**
 * Asistan hangi ekranın verisiyle konuşacağını bilmeli; `store.page` asistana geçince
 * değiştiği için son ARAÇ ekranı ayrıca tutuluyor. Buradan izlenmesi bilinçli: `store.page`
 * birçok yerden doğrudan atanıyor, tek bir aksiyona bağlamak hepsini elden geçirmeyi
 * gerektirirdi.
 */
watch(
  () => store.page,
  (page, previous) => {
    if (TOOL_PAGES.includes(page)) store.lastToolPage = page;
    pageSlidesBack.value = NAV.findIndex((item) => item.key === page) < NAV.findIndex((item) => item.key === previous);
  },
  { immediate: true },
);

/**
 * Yalnızca ekranda gösterilecek veri henüz yokken görünür. Uygulama yerel veritabanından
 * çalışır; arka plandaki eşitleme sessizdir ve ekranı oynatmaz.
 */
const screenLoading = computed(() => {
  if (store.page === "today" && store.todayBusy && !store.today) return "İş kuyruğu yükleniyor…";
  if (store.page === "products" && (store.loading || store.catalogBusy) && !store.allRows.length) return "Ürün kataloğu yükleniyor…";
  if (store.page === "contacts" && store.contactsBusy && !store.contacts.length) return "Kişiler yükleniyor…";
  if (store.page === "quotes" && store.quotesBusy && !store.quotes.length) return "Teklifler yükleniyor…";
  if (KIND_BY_PAGE[store.page] && store.storePagesBusy && !store.storePages.length) return "Mağaza kayıtları yükleniyor…";
  if (TOOL_PAGES.includes(store.page) && (store.opportunityBusy || store.opportunityLoading)) {
    return store.opportunityBusy ? "Search Console analizi hazırlanıyor…" : "SEO raporu yükleniyor…";
  }
  return "";
});

function refreshTeamScreen(reuseTodayInputs = false, refreshTodayDecisions = false) {
  if (store.page === "today") return store.loadToday(reuseTodayInputs, refreshTodayDecisions);
  if (store.page === "contacts") return store.loadContacts();
  if (store.page === "quotes") return store.loadQuotes();
  if (store.page === "products") return store.refreshProductsSource().catch((error) => store.toast(String(error), "error"));
}

watch([teamTodayMode, teamTodayScope], () => {
  const scope = teamTodayScope();
  const team = teamTodayMode();
  store.resetTodaySource();
  if (workspaceOpen.value && (store.page === "today" || scope)) {
    void store.loadToday().then(() => {
      if (scope === teamTodayScope() && team === teamTodayMode()) return store.loadSession();
    });
  }
});

let todayRealtimeAvailable = false;
watch([teamClient, teamTodayScope, () => teamSession.value?.user.id], ([client, scope, user], _, cleanup) => {
  if (!client || !scope || !user) return;
  const workspace = teamWorkspace.value;
  let refreshTimer: number | undefined;
  const refresh = () => {
    if (scope !== teamTodayScope() || (store.page !== "today" && !store.session?.session_id)) return;
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => void store.loadToday(), 250);
  };
  const filter = `workspace_id=eq.${workspace}`;
  let active = true;
  const channel = client.channel(`today:${workspace}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "team_today_decisions", filter }, refresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "team_contacts", filter }, refresh)
    .subscribe((status) => {
      if (!active || scope !== teamTodayScope()) return;
      todayRealtimeAvailable = status === "SUBSCRIBED";
      if (todayRealtimeAvailable) refresh();
    });
  cleanup(() => {
    active = false;
    todayRealtimeAvailable = false;
    window.clearTimeout(refreshTimer);
    void client.removeChannel(channel);
  });
});

watch([teamProject, teamUser, teamWorkspace], () => {
  teamPanelOpen.value = false;
  store.resetContactsSource();
  store.resetQuoteSource();
  store.resetProductsSource();
  store.resetStorePagesSource();
  resetTeamQuoteIndicators();
  if (startupReady.value && teamSession.value && !teamRestoring.value) resetTeamConnectionStatus();
  if (!workspaceOpen.value) return;
  if (store.page !== "today") void refreshTeamScreen();
  const pageKind = KIND_BY_PAGE[store.page];
  if (pageKind) void store.loadStorePages(pageKind);
  if (store.page !== "products") void store.reload().catch((error) => store.toast(String(error), "error"));
});

async function refreshGscOutcomes() {
  if (TOOL_PAGES.includes(store.page) || store.outcomeSummary) await store.loadOutcomes();
  else await teamOutcomeInputs();
}

watch([teamGscMode, teamMeasurementScope], () => {
  store.opportunity = null;
  store.outcomeSummary = null;
  store.outcomeBadges = {};
  store.opportunityError = "";
  if (!workspaceOpen.value) return;
  void store.loadOpportunityCache();
  void refreshGscOutcomes().catch(console.warn);
});

/** Arka plan eşitlemesi sürüyor mu; kenar çubuğundaki durum satırında gösterilir. */
const syncing = ref(false);
let checkingConnection = false;
let checkAgain = false;
/** Ekip verisinin arka planda yenilenme aralığı (kullanıcı kararı: 1 dakika). */
const SYNC_INTERVAL = 60_000;
/** Son tam eşitlemenin zamanı; pencere öne gelince yeniden eşitlemeyi seyreltmek için. */
let lastFullSync = 0;

async function checkTeamConnection(force = false) {
  if (!startupReady.value || !teamUser.value) return;
  if (checkingConnection) {
    checkAgain ||= force;
    return;
  }
  checkingConnection = true;
  syncing.value = force;
  try {
    if (!teamSession.value && navigator.onLine) await restoreTeamSession();
    if (force && !teamWorkspace.value) await resolveTeamWorkspace();
    if (!teamUser.value || !teamWorkspace.value) return;
    const wasReachable = teamReachable.value;
    const hadAccessIssue = teamAccessIssue.value;
    const reachable = await probeTeamConnection();
    if (!reachable) {
      if (workspaceOpen.value && (force || wasReachable !== false)) await refreshTeamScreen();
      return;
    }
    if (teamAccessIssue.value) return;
    void flushTeamGsc().catch(console.warn);
    const measurements = flushTeamGscSnapshots().catch(console.warn);
    const reports = flushGscReports().catch(console.warn);
    void flushTeamStorePages().catch(console.warn);
    void flushTeamIdeasoftReceipts().catch(console.warn);
    const pendingContacts = contactSync.value.pending;
    const pendingSeo = teamSeoSync.value.pending;
    const queued = pendingContacts || teamQuoteQueue.value.pending || pendingSeo
      || (teamTodaySync.value.scope === teamTodayScope() && teamTodaySync.value.pending);
    if (force || wasReachable !== true || hadAccessIssue || queued) {
      // A queued quote can refer to a customer that must be sent first.
      for (const flush of [flushTeamContacts, flushTeamQuotes, flushTeamProductSeo]) {
        try {
          await flush();
        } catch (error) {
          store.toast(String(error), "error");
        }
      }
      const todayChanged = await flushTeamToday().catch((error) => { console.warn(error); return false; });
      const reuseTodayInputs = wasReachable === true && !hadAccessIssue && !todayChanged &&
        pendingContacts === contactSync.value.pending && pendingSeo === teamSeoSync.value.pending;
      await refreshTeamScreen(reuseTodayInputs, force || !todayRealtimeAvailable);
      if (store.page !== "today" && store.session?.session_id && !reuseTodayInputs) await store.loadToday();
      if (wasReachable !== true || hadAccessIssue) {
        const pageKind = KIND_BY_PAGE[store.page];
        await Promise.allSettled([
          store.page !== "contacts" ? teamContacts.list("", true, "", "") : undefined,
          store.page !== "quotes" ? teamQuotes.list() : undefined,
          refreshTeamCatalog(),
          measurements.then(refreshGscOutcomes),
          reports.then(() => store.loadOpportunityCache()),
          pageKind ? flushTeamStorePages().then(() => store.loadStorePages(pageKind)) : undefined,
        ]);
      }
    }
    if (force) lastFullSync = Date.now();
  } finally {
    checkingConnection = false;
    syncing.value = false;
    if (checkAgain) {
      checkAgain = false;
      void checkTeamConnection(true);
    }
  }
}

watch([() => teamSession.value?.user.id, teamWorkspace], () => { void checkTeamConnection(true); });
watch(teamConnectionRetry, () => { void checkTeamConnection(true); });
let syncTimer: number | undefined;
function connected() {
  void checkTeamConnection(true);
}
/** Yerelde bekleyen, henüz sunucuya gönderilmemiş değişiklik var mı. */
function hasQueuedChanges() {
  return !!(contactSync.value.pending || teamQuoteQueue.value.pending || teamSeoSync.value.pending
    || (teamTodaySync.value.scope === teamTodayScope() && teamTodaySync.value.pending));
}
/**
 * Arka plan eşitlemesi: bağlantı koptuysa yeniden dener, yerelde bekleyen değişiklikleri
 * gönderir ve dakikada bir ekip verisini yeniler. Durum kenar çubuğunda gösterilir; ekranı
 * oynatan bir uyarı çıkmaz.
 */
function backgroundSync() {
  if (!teamUser.value || !navigator.onLine) return;
  if (teamReachable.value !== true || Date.now() - lastFullSync > SYNC_INTERVAL) void checkTeamConnection(true);
  else if (hasQueuedChanges()) void checkTeamConnection();
  // Site siparişleri: son eşitleme eskiyse açık uygulama alır; yeni kayıt Görevler'e de yansısın.
  if (workspaceOpen.value) void autoSyncSales().then((synced) => { if (synced && store.session?.session_id) void store.loadToday(); });
}
/** Pencere öne geldiğinde: bekleyen iş varsa ya da son eşitleme bir dakikadan eskiyse yenile. */
function focused() {
  if (!teamUser.value || !navigator.onLine) return;
  if (teamReachable.value !== true || hasQueuedChanges() || Date.now() - lastFullSync > SYNC_INTERVAL) connected();
}
function disconnected() {
  markTeamDisconnected();
  if (workspaceOpen.value) void refreshTeamScreen();
}

onMounted(() => {
  void Promise.allSettled([store.loadAppearance(), restoreTeamSession()]).then(() => {
    startupReady.value = true;
    if (navigator.onLine && teamUser.value) connected();
  });
  window.addEventListener("online", connected);
  window.addEventListener("offline", disconnected);
  window.addEventListener("focus", focused);
  syncTimer = window.setInterval(backgroundSync, 30_000);
  window.addEventListener("keydown", onKey);
  window.addEventListener("click", enableTeamSound, { capture: true, passive: true });
  window.addEventListener("keydown", enableTeamSound, { capture: true, passive: true });
});
onUnmounted(() => {
  window.removeEventListener("online", connected);
  window.removeEventListener("offline", disconnected);
  window.removeEventListener("focus", focused);
  window.clearInterval(syncTimer);
  window.removeEventListener("keydown", onKey);
  window.removeEventListener("click", enableTeamSound, true);
  window.removeEventListener("keydown", enableTeamSound, true);
  resetTeamNotice();
  if (teamAudio) void teamAudio.close().catch(() => {});
});
</script>

<template>
  <StartupIntro :ready="startupReady" :match="workspaceOpen" />
  <TeamSignIn v-if="!workspaceOpen" :checking="!startupReady" />
  <div v-else class="app">
    <Sidebar :activity="screenLoading || (syncing ? 'Eşitleniyor…' : '')" />

    <main class="main">
      <header class="topbar">
        <div>
          <div class="pg-title">{{ pageTitle }}</div>
          <div class="pg-sub">{{ pageSub }}</div>
        </div>
        <div class="topbar-right">
          <template v-if="isProducts">
            <div class="sync-info">
              <span v-if="!teamUser || !teamWorkspace" class="last">Son güncelleme: {{ fmtSync() }}</span>
              <div v-if="store.allRows.length" class="progress" :title="`${store.counts.tamamlandi} ürün tamamlandı`">
                <div class="pbar">
                  <div class="pfill" :style="{ width: donePct + '%' }"></div>
                </div>
                <span class="ptext">{{ store.counts.tamamlandi }}/{{ store.allRows.length }} tamamlandı</span>
              </div>
            </div>
            <bl-button icon="change" :disabled="store.syncing" :aria-busy="store.syncing" @bl-click="store.sync()" :loading="store.syncing"><span>{{ catalogSyncLabel }}</span></bl-button>
            <span class="screen-reader-only" role="status" aria-atomic="true">{{ store.syncing ? catalogSyncLabel : "" }}</span>
          </template>
          <span class="team-panel-trigger">
            <bl-button ref="teamPanelButton" :variant="teamPanelOpen ? 'primary' : 'secondary'" kind="neutral" icon="people" :label="teamPanelLabel"
              :title="teamPanelLabel" aria-controls="team-chat-panel" :aria-expanded="teamPanelOpen" @bl-click="setTeamPanelOpen(!teamPanelOpen)" />
            <span v-if="teamUnread" class="team-unread" aria-hidden="true">{{ teamUnread > 99 ? "99+" : teamUnread }}</span>
          </span>
        </div>
      </header>

      <UpdateModal />
      <TeamPasswordDialog :open="passwordPrompt" required @close="passwordPrompt = false" @changed="passwordPrompt = false" />
      <SetupWizard />
      <StartupCheck />
      <FocusSummaryModal />
      <DailyReminder />

      <div class="workspace" :class="{ 'workspace-pinned': teamPanelOpen && teamPanelPinned }">
        <div class="workspace-content">
          <!-- Odak seansı ekran değiştiğinde de görünür kalır. -->
          <FocusBar />
          <SeoTabs />
          <div class="workspace-viewport">
            <Transition name="surface-slide" @leave="removePreviousPage">
              <!-- Katalog ekranları aynı bileşeni kullandığı için geçişte seçim ve arama sıfırlanmalı. -->
              <div :key="store.page" class="workspace-page" :class="{ 'workspace-page-back': pageSlidesBack }">
                <component :is="PAGES[store.page]" ref="pageRef" />
              </div>
            </Transition>
          </div>
        </div>
        <TeamChatPanel
          ref="teamChatPanel"
          v-model:pinned="teamPanelPinned"
          :open="teamPanelOpen"
          @update:open="setTeamPanelOpen"
          @unread-change="teamUnread = $event"
          @incoming-message="showTeamNotice"
          @play-video="playTeamChatVideo"
        />
      </div>
    </main>

    <TeamChatPlayer v-if="workspaceOpen && !desktop" :video="teamChatVideo" :scope="teamChatVideoScope" @close="teamChatVideo = null" />

    <bl-notification ref="notifier"></bl-notification>
  </div>
</template>

<style scoped>
.app {
  display: flex;
  height: 100vh;
  width: 100vw;
  min-width: 1200px;
  background: var(--c-bg);
  color: var(--c-text);
  overflow: hidden;
}
.main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.workspace {
  --team-chat-width: min(100%, clamp(284px, 24vw, 380px));
  position: relative;
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 0px;
  grid-template-rows: minmax(0, 1fr);
  min-height: 0;
  transition: grid-template-columns var(--slide-duration) var(--slide-easing);
}
.workspace-content, .workspace-viewport, .workspace-page {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.workspace-viewport, .workspace-page { flex: 1; }
.workspace-viewport { overflow: clip; }
.workspace-page-back { --slide-enter-offset: calc(-1 * var(--slide-distance)); }
.workspace-page.surface-slide-enter-active:focus-within {
  transition: none;
  transform: none;
  opacity: 1;
}
.workspace-pinned { grid-template-columns: minmax(0, 1fr) var(--team-chat-width); }
.workspace-pinned :deep(.list-panel) { width: clamp(220px, 34%, 392px); }
.topbar {
  flex: none;
  height: 64px;
  border-bottom: 1px solid var(--c-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
}
.pg-title {
  font-size: var(--bl-font-size-xl);
  font-weight: var(--bl-font-weight-semibold);
  letter-spacing: -0.02em;
  color: var(--c-text);
}
.pg-sub {
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
  margin-top: 1px;
}
.topbar-right {
  display: flex;
  align-items: center;
  gap: 16px;
}
.team-panel-trigger { position: relative; display: inline-flex; flex: none; }
.team-unread {
  position: absolute;
  inset: -5px -5px auto auto;
  min-width: 17px;
  padding: 0 4px;
  height: 17px;
  line-height: 15px;
  border: 1px solid var(--c-bg);
  border-radius: var(--bl-border-radius-pill);
  color: var(--bl-color-neutral-full);
  background: var(--bl-color-primary);
  font-size: var(--bl-font-size-xs);
  font-weight: var(--bl-font-weight-semibold);
  font-variant-numeric: tabular-nums;
}
.sync-info {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.last {
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
}
.progress {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pbar {
  width: 140px;
  height: 5px;
  border-radius: var(--bl-border-radius-pill);
  background: var(--c-track);
  overflow: hidden;
}
.pfill {
  height: 100%;
  background: var(--green);
  border-radius: var(--bl-border-radius-pill);
  transition: width 0.35s cubic-bezier(0.32, 0.72, 0, 1);
}
.ptext {
  font-size: var(--bl-font-size-s);
  color: var(--c-faint);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.screen-reader-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
</style>
