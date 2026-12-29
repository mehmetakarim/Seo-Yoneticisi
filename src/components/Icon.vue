<script setup lang="ts">
import { computed } from "vue";

// `strokeWidth` eski çizgi ikonlarından kalan bir ayar; Baklava ikonları dolgulu olduğu için
// etkisi yok. Çağrı yerleri bozulmasın diye kabul edilmeye devam ediyor.
const props = defineProps<{ name: string; size?: number; strokeWidth?: number }>();

// Uygulamanın ikon adları → Baklava (Trendyol) ikon seti. Çağrı yerleri kendi adlarını
// kullanmaya devam eder; görsel dil tek yerden değişir.
const BAKLAVA: Record<string, string> = {
  search: "search", box: "product", settings: "settings", sun: "sun", refresh: "change",
  check: "check", undo: "turn_back", users: "people", phone: "phone", calendarClock: "calendar",
  image: "image", arrowRight: "arrow_right", gitBranch: "external_share", chartLine: "graphic",
  listPlus: "add_note", listFilter: "filter", cornerUpRight: "go_forward", dots: "more_horizontal",
  external: "external_link", tag: "label", type: "format_size", copy: "copy", sparkles: "ai",
  loader: "loading", badgeCheck: "check_fill", fileText: "document", code: "code",
  clipboardList: "report", fileEdit: "edit", link: "link", database: "save", download: "download",
  upload: "upload", eye: "eye_on", info: "info", alert: "warning", x: "close", plus: "plus",
  clock: "clock", layout: "layout_left", trendUp: "growth", trendDown: "graphic_decrease",
  split: "two_sided_arrow", archive: "archive", message: "message", paperclip: "attach",
  smile: "happy", pin: "pushpin", cart: "shopping_bag",
};

// Baklava setinde karşılığı olmayan ikonlar (Lucide yolu, dolgulu çizilir).
const FALLBACK: Record<string, string> = {
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
};

const baklava = computed(() => BAKLAVA[props.name]);
const px = computed(() => `${props.size ?? 16}px`);
</script>

<template>
  <bl-icon v-if="baklava" class="ikon" :name="baklava" :style="{ fontSize: px }" />
  <svg
    v-else
    class="ikon"
    :width="size ?? 16"
    :height="size ?? 16"
    viewBox="0 0 24 24"
    fill="currentColor"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    v-html="FALLBACK[name] ?? ''"
  />
</template>

<style scoped>
/* Eski satır içi <svg> ile aynı kutu davranışı: esnek satırlarda büzülmez. :where ile özgüllük düşük
   tutulur ki çağıran bileşenin kendi kuralları (renk, hiza, döndürme) üstün gelsin. */
:where(.ikon) { display: inline-block; flex: none; line-height: 0; }
</style>
