<script setup lang="ts">
/**
 * Açılış animasyonu. Ekranın iskeleti çizgilerle çizilir, izometrik bakışta katmanlara
 * ayrılır, uygulama hazır olunca düzleşip gerçek ekranın üstüne oturur ve kaybolur.
 *
 * İskelet temsili değil: gerçek ekrandan ölçülür (`introLayout.ts`). Açılışın başında ekran
 * henüz yüklenmediği için önce son açılışta saklanan ölçüm çizilir; ekran yüklenince taze
 * ölçümle değiştirilir ve bir sonraki açılış için saklanır. Saklı ölçüm yoksa (ilk açılış,
 * pencere boyutu değişmiş) ekranın yüklenmesi beklenir, sonra çizilir.
 *
 * Pencere tepsiye gizlenip geri açıldığında da oynar: gizlenirken ekran örtülür ki pencere
 * geri geldiğinde arayüz bir an görünüp kaybolmasın, açılınca o anki ekran ölçülüp çizilir.
 */
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { introEnabled, introPreview } from "../intro";
import { loadIntroLayout, measureIntroLayout, saveIntroLayout, screenBusy, type IntroLayout, type IntroShape } from "../introLayout";
import { windowVisible } from "../background";

const props = defineProps<{
  /** Oturum denetimi bitti mi? Bitene kadar izometrik duruşta beklenir. */
  ready: boolean;
  /** Altında uygulama ekranı mı var? Giriş ekranı varsa animasyon oynamadan kaybolur. */
  match: boolean;
}>();

/** İzometrik duruşun en kısa süresi, ekranın dolmasını bekleme üst sınırı ve geçişler (ms). */
const HOLD_MIN = 1900;
/** Tepsiden geri açılışta ekran zaten hazırdır; izometrik duruş kısa tutulur. */
const HOLD_REOPEN = 1100;
const WAIT_MAX = 6000;
const FLATTEN = 650;
const FADE = 260;
const POLL = 250;

type Phase = "wait" | "draw" | "iso" | "flat" | "out";
const calmMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const wanted = () => !calmMotion && introEnabled(localStorage);
const shown = ref(wanted());
const phase = ref<Phase>("wait");
/** Taze ölçüm sonradan yerine konduğunda çizgiler yeniden çizilmez, hazır görünür. */
const instant = ref(false);
const layout = shallowRef<IntroLayout | null>(null);
const host = ref<HTMLElement | null>(null);
let timers: number[] = [];
let drawnAt = 0;

function later(run: () => void, ms: number) {
  timers.push(window.setTimeout(run, ms));
}
function clear() {
  timers.forEach((id) => window.clearTimeout(id));
  timers = [];
}
function hide() {
  clear();
  phase.value = "out";
  later(() => { shown.value = false; layout.value = null; }, FADE);
}

function measure(): IntroLayout | null {
  const root = document.querySelector(".app");
  if (!root || screenBusy(root)) return null;
  const measured = measureIntroLayout(root, host.value);
  return measured.shapes.length > 12 ? measured : null;
}

function draw(next: IntroLayout) {
  instant.value = false;
  layout.value = next;
  phase.value = "draw";
  drawnAt = performance.now();
  // İlk kare çizildikten sonra izometrik duruşa geç; yoksa geçiş oynamadan son hâle atlar.
  // (Zamanlayıcıyla: pencere arka plandayken kare geri çağrısı hiç gelmez, animasyon takılırdı.)
  later(() => { if (phase.value === "draw") phase.value = "iso"; }, 50);
}

/** Düzleş ve kaybol. Taze ölçüm varsa çizim önce onunla değiştirilir ve saklanır. */
function settle(fresh: IntroLayout | null) {
  clear();
  if (fresh) saveIntroLayout(localStorage, fresh);
  const start = () => {
    if (fresh && layout.value !== fresh) {
      instant.value = true;
      layout.value = fresh;
    }
    phase.value = "flat";
    later(hide, FLATTEN);
  };
  if (phase.value === "wait") {
    // Saklı ölçüm yoktu: çizim şimdi başlıyor, izometrik duruşu tam süresince göster.
    if (!fresh) return hide();
    draw(fresh);
    later(start, HOLD_MIN);
  } else later(start, Math.max(0, HOLD_MIN - (performance.now() - drawnAt)));
}

/** Ekran dolana kadar ölçmeyi sürdür: iki ardışık ölçüm aynı sayıda öğe verince dolmuş say. */
function awaitScreen(startedAt: number, last = -1) {
  if (props.ready && !props.match) return hide();
  const fresh = props.ready ? measure() : null;
  const count = fresh?.shapes.length ?? -1;
  if (fresh && count === last) return settle(fresh);
  if (performance.now() - startedAt > WAIT_MAX) return settle(fresh);
  later(() => awaitScreen(startedAt, count), POLL);
}

function play() {
  clear();
  instant.value = false;
  phase.value = "wait";
  shown.value = true;
  const cached = loadIntroLayout(localStorage, window.innerWidth, window.innerHeight);
  if (cached) draw(cached);
  awaitScreen(performance.now());
}

/** O an açık olan ekranı ölçüp çizer: Ayarlar'daki önizleme ve tepsiden geri açılış. */
function replay(hold: number) {
  clear();
  const fresh = props.match ? measure() : null;
  if (!fresh) { if (shown.value) hide(); return; }
  saveIntroLayout(localStorage, fresh);
  shown.value = true;
  draw(fresh);
  later(() => { phase.value = "flat"; later(hide, FLATTEN); }, hold);
}
function preview() {
  if (!calmMotion) replay(HOLD_MIN);
}

/** Pencere gizlendi: geri açıldığında arayüz çıplak görünmesin diye ekranı şimdiden ört. */
let covered = false;
function cover() {
  if (!wanted()) return;
  clear();
  layout.value = null;
  instant.value = false;
  phase.value = "wait";
  shown.value = true;
  covered = true;
}
/** Pencere geri açıldı (ya da örtülüyken odak geldi): animasyonu oynat. */
function reopen() {
  if (!covered && !wanted()) return;
  covered = false;
  if (!wanted()) { shown.value = false; return; }
  replay(HOLD_REOPEN);
}
// "Geri açıldı" haberi gelmezse örtü ekranda kalmasın: pencere odak alınca da açılır.
const onFocus = () => { if (covered) reopen(); };

const unlisten: (() => void)[] = [];
onMounted(async () => {
  window.addEventListener("focus", onFocus);
  try {
    const { listen } = await import("@tauri-apps/api/event");
    unlisten.push(await listen("main-hidden", cover), await listen("main-shown", reopen));
  } catch {
    // Masaüstü kabuğu yoksa (tarayıcı) pencere gizlenmez; dinleyecek bir şey yok.
  }
  if (!shown.value) return;
  // Bilgisayar açılışında tepside gizli başlar: örtülü bekle, pencere açılınca oyna.
  if (!await windowVisible()) { cover(); return; }
  play();
});
watch(introPreview, preview);
onUnmounted(() => {
  clear();
  window.removeEventListener("focus", onFocus);
  unlisten.forEach((stop) => stop());
});

/** Tıklayınca geç. */
function skip() {
  if (phase.value !== "out") hide();
}

const layers = computed(() => {
  const groups: IntroShape[][] = [[], [], []];
  layout.value?.shapes.forEach((shape) => groups[shape.l].push(shape));
  return groups;
});
const viewBox = computed(() => `0 0 ${layout.value?.w ?? 1} ${layout.value?.h ?? 1}`);

/** Çizim soldan sağa, yukarıdan aşağı süpürür; çerçeve önce, vurgular en son gelir. */
function delay(shape: IntroShape): string {
  const current = layout.value;
  if (!current) return "0ms";
  const sweep = 0.7 * (shape.y / current.h) + 0.3 * (shape.x / current.w);
  return `${Math.round([0, 220, 420][shape.l] + sweep * [260, 620, 620][shape.l])}ms`;
}
</script>

<template>
  <div v-if="shown" ref="host" class="intro" :class="[`p-${phase}`, { instant }]" aria-hidden="true" @click="skip">
    <div v-if="layout" class="stage">
      <!-- Zemin: izometrik duruşta alttaki ikinci tabaka. -->
      <svg class="layer l-shadow" :viewBox="viewBox">
        <rect class="s" pathLength="1" x="1" y="1" :width="layout.w - 2" :height="layout.h - 2" rx="10" />
      </svg>
      <svg v-for="(shapes, index) in layers" :key="index" class="layer" :class="`l-${index}`" :viewBox="viewBox">
        <rect v-if="index === 0" class="s" pathLength="1" x="1" y="1" :width="layout.w - 2" :height="layout.h - 2" rx="10" />
        <template v-for="(shape, at) in shapes" :key="at">
          <rect v-if="shape.t === 'r'" class="s" pathLength="1" :style="{ '--d': delay(shape) }"
            :x="shape.x" :y="shape.y" :width="shape.w" :height="shape.h" :rx="shape.r" />
          <line v-else-if="shape.t === 'l'" class="s" pathLength="1" :style="{ '--d': delay(shape) }"
            :x1="shape.x" :y1="shape.y" :x2="shape.x + shape.w" :y2="shape.y + shape.h" />
          <rect v-else class="f" :style="{ '--d': delay(shape), '--o': shape.o, fill: shape.c }"
            :x="shape.x" :y="shape.y" :width="shape.w" :height="shape.h" :rx="shape.r" />
        </template>
      </svg>
    </div>
  </div>
</template>

<style scoped>
.intro {
  --wire: color-mix(in srgb, var(--accent) 50%, var(--c-soft));
  position: fixed;
  inset: 0;
  z-index: 10000;
  overflow: hidden;
  background: var(--c-bg);
  perspective: 2200px;
  transition: opacity 260ms ease-out;
}
.stage, .layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.stage {
  transform-style: preserve-3d;
  transform: rotateZ(-3deg) scale(0.84);
  transition: transform 1150ms cubic-bezier(0.3, 0.7, 0.2, 1);
}
.layer {
  overflow: visible;
  transition: transform 1000ms cubic-bezier(0.3, 0.7, 0.2, 1), opacity 500ms ease-out;
}
.l-shadow { opacity: 0; }

.p-iso .stage { transform: rotateX(56deg) rotateZ(-32deg) scale(0.56); }
.p-iso .l-shadow { transform: translateZ(-70px); opacity: 0.45; }
.p-iso .l-1 { transform: translateZ(60px); }
.p-iso .l-2 { transform: translateZ(120px); }

.p-flat .stage, .p-out .stage { transform: none; transition: transform 650ms cubic-bezier(0.6, 0, 0.2, 1); }
.p-flat .layer, .p-out .layer { transform: none; transition-duration: 650ms, 300ms; }
.p-out { opacity: 0; pointer-events: none; }

.s {
  fill: none;
  stroke: var(--wire);
  stroke-width: 1.2;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: intro-draw 620ms cubic-bezier(0.4, 0, 0.2, 1) var(--d, 0ms) forwards;
}
.f {
  opacity: 0;
  animation: intro-fill 420ms ease-out var(--d, 0ms) forwards;
}
.instant .s { animation: none; stroke-dashoffset: 0; }
.instant .f { animation: none; opacity: var(--o, 1); }

@keyframes intro-draw { to { stroke-dashoffset: 0; } }
@keyframes intro-fill { to { opacity: var(--o, 1); } }
</style>
