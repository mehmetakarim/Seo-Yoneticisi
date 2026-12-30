<script setup lang="ts">
/**
 * Günlük görev hatırlatıcısı — kullanıcı o gün hiç iş tamamlamadıysa, belirlenen saatten sonra
 * tam ekran çıkar (Aşama 5). Kabukta yaşar: hangi ekranda olunursa olunsun görünür.
 *
 * Karar mantığı `reminder.ts` içinde. Burası dakikada bir bakar; ucuz koşullar (saat, günlük hak)
 * tutmadıkça ağa gitmez. Pencere arkadaysa görev çubuğunda dikkat çeker.
 */
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { useStore } from "../store";
import { teamTodayMode, teamTodayScope, teamTodaySync } from "../teamToday";
import { TOPICS } from "../topics";
import {
  loadReminderSettings, loadReminderState, ownDoneMarked, reminderDue, reminderWindowOpen,
  saveReminderState, shownState, snoozedState, type ReminderSettings,
} from "../reminder";
import { applyBackground, systemNotice, windowVisible } from "../background";
import Icon from "./Icon.vue";

const store = useStore();
const open = ref(false);
const settings = ref<ReminderSettings>(loadReminderSettings());
const shown = ref(0);
const box = ref<HTMLElement | null>(null);
/** Liste ve ekip sayımı en çok on dakikada bir ağdan okunur; arada eldeki veriyle karar verilir. */
const REFRESH_MS = 10 * 60_000;
let fetchedAt = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let first: ReturnType<typeof setTimeout> | null = null;
let checking = false;

const waiting = computed(() => (store.today?.items ?? []).filter((item) => !item.done));
const minutes = computed(() => waiting.value.reduce((sum, item) => sum + item.minutes, 0));
const topics = computed(() => TOPICS
  .map((topic) => ({ topic, count: waiting.value.filter((item) => topic.buckets.includes(item.bucket)).length }))
  .filter((row) => row.count));
const canStart = computed(() => store.sessionCanStart && !store.session?.session_id
  && (!teamTodayMode() || (teamTodaySync.value.scope === teamTodayScope() && teamTodaySync.value.canEdit)));

/** Kullanıcının bugün tamamladığı iş: ekipte kendi satırı, tek başına kullanımda listenin tamamı. */
function ownDone(): number {
  if (ownDoneMarked()) return 1;
  if (teamTodayMode()) return store.teamDoneToday.find((row) => row.me)?.count ?? 0;
  return store.today?.done_count ?? 0;
}

async function check() {
  if (checking || open.value) return;
  // Ekip kipinde çalışma alanı hazır değilse (oturum yok) hatırlatma da yok.
  if (teamTodayMode() && !teamTodayScope()) return;
  // Başka bir pencere (kurulum, güncelleme, kayıt formu) açıkken araya girilmez.
  if (document.querySelector('bl-dialog[open], dialog[open], [aria-modal="true"]')) return;
  const now = new Date();
  settings.value = loadReminderSettings();
  if (!reminderWindowOpen(now, settings.value, loadReminderState()) || store.session?.session_id) return;
  checking = true;
  try {
    if (!store.today || Date.now() - fetchedAt > REFRESH_MS) {
      fetchedAt = Date.now();
      await Promise.all([store.loadToday(), store.loadTeamDoneToday()]);
    }
    const state = loadReminderState();
    const facts = { ownDone: ownDone(), open: waiting.value.length, busy: !!store.session?.session_id };
    if (!reminderDue(new Date(), settings.value, state, facts)) return;
    const next = shownState(new Date(), state);
    saveReminderState(next);
    shown.value = next.shown;
    open.value = true;
    // Pencere tepsiye gizliyse hatırlatma bildirim olarak gider; tam ekran uyarı pencere
    // açıldığında kullanıcıyı karşılar.
    if (await windowVisible()) void attention();
    else void systemNotice("Bugün henüz bir iş tamamlamadınız", `${waiting.value.length} iş bekliyor · yaklaşık ${minutes.value} dakika. Açmak için tepsideki Inside Manager simgesine tıklayın.`);
    await nextTick();
    box.value?.querySelector<HTMLElement>("bl-button")?.focus();
  } catch {
    // Liste okunamadıysa hatırlatma bir sonraki denemeye kalır.
  } finally {
    checking = false;
  }
}

/** Pencere arkada ya da simge durumundaysa görev çubuğunda dikkat çeker; öne zorla getirmez. */
async function attention() {
  try {
    const { getCurrentWindow, UserAttentionType } = await import("@tauri-apps/api/window");
    await getCurrentWindow().requestUserAttention(UserAttentionType.Informational);
  } catch {
    // Tarayıcı düzeneğinde ya da izin yoksa sessizce geçilir.
  }
}

/** Her kapanış ertelemedir: iş tamamlanmazsa süre dolunca yeniden çıkar (günlük hakka kadar). */
function close() {
  saveReminderState(snoozedState(new Date(), loadReminderState(), settings.value));
  open.value = false;
}
function openTasks() {
  close();
  store.sessionList = true;
  store.page = "today";
}
async function startSession() {
  close();
  store.page = "today";
  const saved = Number(localStorage.getItem("focus-minutes"));
  await store.startSession([15, 25, 45].includes(saved) ? saved : undefined);
}

onMounted(() => {
  void applyBackground(settings.value);
  // Açılışta veriler yüklenirken araya girmemek için ilk bakış biraz gecikir.
  first = setTimeout(() => void check(), 20_000);
  timer = setInterval(() => void check(), 60_000);
});
onUnmounted(() => {
  if (first) clearTimeout(first);
  if (timer) clearInterval(timer);
});
defineExpose({ check });
</script>

<template>
  <Teleport to="body">
    <Transition name="hatirlat">
      <div v-if="open" class="hatirlat" role="dialog" aria-modal="true" aria-labelledby="hatirlat-baslik" @keydown.esc.stop="close">
        <div ref="box" class="ic">
          <span class="simge"><Icon name="sun" :size="28" :stroke-width="1.8" aria-hidden="true" /></span>
          <h2 id="hatirlat-baslik">Bugün henüz bir iş tamamlamadınız</h2>
          <p class="ozet"><b>{{ waiting.length }} iş</b> bekliyor · yaklaşık {{ minutes }} dakika</p>
          <div class="konular">
            <span v-for="row in topics" :key="row.topic.key" class="konu" :class="`k-${row.topic.key}`">
              <Icon :name="row.topic.icon" :size="14" aria-hidden="true" /> {{ row.topic.label }} <b>{{ row.count }}</b>
            </span>
          </div>
          <div class="dugmeler">
            <bl-button v-if="canStart" size="large" icon="clock" @bl-click="startSession()">Odak seansı başlat</bl-button>
            <bl-button size="large" :variant="canStart ? 'secondary' : 'primary'" @bl-click="openTasks()">Görevleri aç</bl-button>
            <bl-button size="large" variant="tertiary" kind="neutral" @bl-click="close()">Sonra hatırlat ({{ settings.snoozeMinutes }} dk)</bl-button>
          </div>
          <p class="not">
            Bugünkü {{ shown }}. hatırlatma<template v-if="settings.maxPerDay > 1"> (günde en çok {{ settings.maxPerDay }})</template>
            · Saati ve sıklığı Ayarlar → İş akışı bölümünden değiştirebilirsiniz.
          </p>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.hatirlat { position: fixed; inset: 0; z-index: 900; display: flex; align-items: center; justify-content: center; padding: 32px; background: var(--c-bg); overflow-y: auto; }
.ic { width: 100%; max-width: 620px; text-align: center; }
.simge { display: inline-flex; align-items: center; justify-content: center; width: 60px; height: 60px; border-radius: 50%; background: var(--accent-tint); color: var(--accent); margin-bottom: 20px; }
h2 { margin: 0 0 8px; font-size: 28px; line-height: 1.25; font-weight: var(--bl-font-weight-semibold); color: var(--c-text); }
.ozet { margin: 0 0 20px; font-size: var(--bl-font-size-l); color: var(--c-mid); }
.ozet b { color: var(--c-text); font-variant-numeric: tabular-nums; }
.konular { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-bottom: 28px; }
.konu { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: var(--bl-border-radius-pill); background: var(--konu-bg); color: var(--konu); font-size: var(--bl-font-size-s); }
.konu b { font-variant-numeric: tabular-nums; }
.dugmeler { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; }
.not { margin: 28px 0 0; font-size: var(--bl-font-size-s); line-height: 1.6; color: var(--c-faint); }
.hatirlat-enter-active, .hatirlat-leave-active { transition: opacity 0.18s ease; }
.hatirlat-enter-from, .hatirlat-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .hatirlat-enter-active, .hatirlat-leave-active { transition: none; } }
</style>
