<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useStore } from "../store";
import { groupedNav, rootOf } from "../navigation";
import { teamAccessIssue, teamCheckedAt, teamReachable, teamRestoring, teamServiceStatus, teamUser, teamWorkspace } from "../teamConnection";
import Icon from "./Icon.vue";

/**
 * Menü 3 öğeden 9'a çıktı (her SEO aracı kendi ekranında). Düz liste hâlinde bu bir
 * "araç kutusu" değil "uzun liste" gibi görünüyordu; grup başlıkları hiyerarşi kuruyor.
 * Kayıt `navigation.ts`'te — buraya yeni öğe eklenmez.
 */
const groups = groupedNav();

const store = useStore();
const openGroup = ref<(typeof groups)[number]["group"] | null>(null);
/** Sekme sayfalarında (SEO raporları) menüde bağlı oldukları öğe seçili görünür. */
const current = computed(() => rootOf(store.page));

watch(
  current,
  (page) => {
    openGroup.value = groups.find(({ items }) => items.some((item) => item.key === page))?.group ?? null;
  },
  { immediate: true },
);

function fmtSync(): string {
  if (!store.lastSync) return "henüz senkron yok";
  return store.lastSync.run_at.replace("T", " ").slice(0, 16);
}

/** Sürmekte olan yükleme ya da eşitleme; bağlantı satırının altında, yer değiştirmeden gösterilir. */
const props = defineProps<{ activity?: string }>();
/**
 * Dakikada bir çalışan arka plan eşitlemesi çoğunlukla bir saniyeden kısa sürer; her seferinde
 * satırın "Eşitleniyor…"a dönüp geri gelmesi ekranı yenileniyor gibi gösteriyordu. Yazı yalnızca
 * iş gerçekten uzarsa görünür.
 */
const shownActivity = ref("");
let activityTimer: number | undefined;
watch(() => props.activity ?? "", (text) => {
  window.clearTimeout(activityTimer);
  if (!text) shownActivity.value = "";
  else if (shownActivity.value) shownActivity.value = text;
  else activityTimer = window.setTimeout(() => { shownActivity.value = text; }, 1500);
}, { immediate: true });

const connection = computed(() => {
  if (!teamUser.value) return teamRestoring.value
    ? { tone: "checking", label: "Ekip oturumu kontrol ediliyor", detail: "" }
    : { tone: "local", label: "Yerel kayıtlar", detail: `Son katalog senkronu · ${fmtSync()}` };
  if (!teamWorkspace.value) return { tone: "checking", label: "Çalışma alanı bekleniyor", detail: "" };
  const detail = teamCheckedAt.value
    ? `Son kontrol · ${teamCheckedAt.value.toLocaleTimeString("tr-TR")}`
    : "";
  if (teamAccessIssue.value) return { tone: "offline", label: "Supabase erişim hatası", detail };
  if (teamServiceStatus.value !== null) return {
    tone: "offline", label: `Supabase servis hatası (${teamServiceStatus.value})`, detail: "Yerel kayıtlar kullanılıyor",
  };
  if (teamReachable.value === false) return { tone: "offline", label: "Çevrimdışı · Yerel kayıtlar", detail };
  if (teamReachable.value === true) return { tone: "online", label: "Çevrimiçi · Supabase", detail };
  return { tone: "checking", label: "Supabase kontrol ediliyor", detail };
});
</script>

<template>
  <aside class="sidebar">
    <nav class="nav om-scroll" aria-label="Ana menü">
      <div v-for="(g, index) in groups" :key="g.group ?? ''" class="nav-group">
        <bl-button
          v-if="g.group"
          class="nav-cap"
          variant="tertiary"
          kind="neutral"
          size="small"
          :icon="openGroup === g.group ? 'arrow_down' : 'arrow_right'"
          :aria-expanded="openGroup === g.group"
          :aria-controls="'nav-group-' + index"
          @bl-click="openGroup = openGroup === g.group ? null : g.group"
        >{{ g.group }}</bl-button>
        <div v-show="!g.group || openGroup === g.group" :id="'nav-group-' + index">
          <bl-button
            v-for="item in g.items"
            :key="item.key"
            class="nav-item"
            :class="{ active: current === item.key }"
            variant="tertiary"
            :kind="current === item.key ? 'default' : 'neutral'"
            :aria-current="current === item.key ? 'page' : undefined"
            :data-nav="item.key"
            @bl-click="store.page = item.key"
          >
            <Icon slot="icon" :name="item.icon" :size="16" />{{ item.label }}
          </bl-button>
        </div>
      </div>
    </nav>

    <bl-switch class="theme-switch" :checked="store.theme === 'dark'"
      @bl-switch-toggle="store.setTheme($event.detail ? 'dark' : 'light')">Koyu tema</bl-switch>

    <div class="sync-status" :data-tone="connection.tone">
      <span class="dot" aria-hidden="true"></span>
      <div>
        <div class="s1" role="status">{{ connection.label }}</div>
        <div v-if="shownActivity || connection.detail" class="s2" :class="{ busy: !!shownActivity }">
          <bl-spinner v-if="shownActivity" size="var(--bl-size-xs)" />{{ shownActivity || connection.detail }}
        </div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  width: clamp(190px, 16vw, 238px);
  flex: none;
  background: var(--c-panel);
  border-right: 1px solid var(--c-border);
  display: flex;
  flex-direction: column;
  padding: 16px 16px 20px;
}
.nav {
  display: flex;
  flex-direction: column;
  /* 9 öğe kısa pencerede taşabilir; tema anahtarı ve senkron durumu hep görünür kalsın. */
  overflow-y: auto;
  min-height: 0;
}
.nav-group + .nav-group {
  margin-top: 8px;
}
/* Gezinme: Baklava bl-button (tertiary). Satır boyunca uzanır ve sola yaslanır. */
.nav-cap, .nav-item {
  --bl-button-display: block;
  --bl-button-justify: flex-start;
  border-radius: var(--bl-border-radius-m);
}
.nav-cap { text-transform: uppercase; letter-spacing: 0.04em; }
.nav-item + .nav-item { margin-top: var(--bl-size-4xs); }
.nav-item.active { background: var(--bl-color-primary-contrast); }
.theme-switch { margin-top: var(--bl-size-m); padding: 0 var(--bl-size-2xs); font: var(--bl-font-body-text-3); color: var(--bl-color-neutral-dark); }
.sync-status {
  margin-top: auto;
  padding: 12px 12px 4px;
  border-top: 1px solid var(--c-border);
  display: flex;
  align-items: center;
  gap: 8px;
}
.dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  background: var(--c-faint);
}
.sync-status[data-tone="online"] .dot {
  background: var(--bl-color-success);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--bl-color-success) 15%, transparent);
}
.sync-status[data-tone="offline"] .dot {
  background: var(--warn-text);
}
.sync-status[data-tone="checking"] .dot {
  background: var(--accent);
}
.s1 {
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-medium);
  color: var(--c-mid);
}
.s2 {
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
  margin-top: 1px;
}
.s2.busy { display: flex; align-items: center; gap: var(--bl-size-3xs); color: var(--bl-color-primary); }
</style>
