<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import { currentMonitor, getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { YouTubeVideo } from "../teamChatLinks";
import { createPlaybackPositions, readPlaybackProgress } from "../teamChatPlayback";
import {
  defaultPlayerWidth, fitPlayerBox, playerHeight, playerWidthRange, resizePlayerBox,
  type PlayerBox, type PlayerBounds, type PlayerCorner, type PlayerPoint,
} from "../teamChatPlayerGeometry";
import Icon from "./Icon.vue";

const props = defineProps<{
  video: YouTubeVideo | null;
  scope: string;
  nativeWindow?: boolean;
  resumeSeconds?: number;
  error?: string;
}>();
const emit = defineEmits<{ close: []; progress: [value: { seconds: number; ended: boolean }] }>();
const nativeWindow = props.nativeWindow && isTauri() ? getCurrentWindow() : null;

type DesktopGeometry = {
  box: PlayerBox;
  bounds: PlayerBounds;
  origin: PhysicalPosition;
  scale: number;
};

type PlayerGesture = {
  pointer: number;
  generation: number;
  start: PlayerPoint;
  box: PlayerBox;
  corner?: PlayerCorner;
  desktop?: Promise<DesktopGeometry | null>;
};

const panel = ref<HTMLElement>();
const handle = ref<HTMLElement>();
const playerSurface = ref<HTMLElement>();
const layout = ref<PlayerBox>();
const moving = ref(false);
const openError = ref(false);
const frame = ref<HTMLIFrameElement>();
const playerFrame = ref<{ url: string; progressOrigin: string; request: number }>();
const playerError = ref(false);
const nativeWidth = ref(defaultPlayerWidth);
const playback = createPlaybackPositions();
let playRequest = 0;
let gestureGeneration = 0;
let gesture: PlayerGesture | undefined;
let opener: HTMLElement | undefined;
let disposed = false;
let nativeBoundsWriting = false;
let nextNativeBounds: { box: PlayerBox; geometry: DesktopGeometry; generation: number } | undefined;
const corners: PlayerCorner[] = ["nw", "ne", "sw", "se"];
const keyboardCorner: PlayerCorner = "nw";
const errorMessage = computed(() => openError.value ? "YouTube tarayıcıda açılamadı." : props.error);

const video = computed(() => {
  const source = props.video;
  if (!source || !/^[\w-]{11}$/.test(source.id)) return null;
  const startSeconds = Number.isSafeInteger(source.startSeconds) && source.startSeconds > 0
    ? Math.min(source.startSeconds, 0xFFFF_FFFF)
    : 0;
  return { id: source.id, startSeconds };
});

function directEmbed(id: string, start: number) {
  const embed = new URL(`https://www.youtube-nocookie.com/embed/${id}`);
  embed.searchParams.set("autoplay", "1");
  embed.searchParams.set("playsinline", "1");
  if (start) embed.searchParams.set("start", String(start));
  return embed.href;
}

async function loadPlayer(source: YouTubeVideo, request: number) {
  const start = playback.start(source);
  if (isTauri()) {
    try {
      const url = new URL(await invoke<string>("team_chat_video_embed", { videoId: source.id, startSeconds: start }));
      if (request !== playRequest) return;
      if (url.protocol === "http:" && url.hostname === "127.0.0.1" && url.port && !url.username && !url.password) {
        playerFrame.value = { url: url.href, progressOrigin: url.origin, request };
        return;
      }
    } catch {
      // The direct embed remains available in HTTP-based webviews.
    }
  }
  if (request !== playRequest) return;
  if (/^https?:$/.test(window.location.protocol)) {
    playerFrame.value = { url: directEmbed(source.id, start), progressOrigin: "", request };
  } else {
    playerError.value = true;
  }
}

function savePlayerProgress(event: MessageEvent) {
  const source = video.value;
  const active = playerFrame.value;
  if (!source || !active || active.request !== playRequest) return;
  const progress = readPlaybackProgress(event, frame.value?.contentWindow ?? null, active.progressOrigin, source.id);
  if (!progress) return;
  playback.update(source, progress);
  if (nativeWindow) emit("progress", progress);
}

const placement = computed(() => {
  const box = layout.value;
  return box ? { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, right: "auto", bottom: "auto" } : undefined;
});

function measure() {
  const element = panel.value;
  const surface = playerSurface.value;
  if (!element || !surface) return null;
  const box: PlayerBox = { x: element.offsetLeft, y: element.offsetTop, width: element.offsetWidth };
  const bounds: PlayerBounds = {
    width: window.innerWidth,
    height: window.innerHeight,
    chromeHeight: element.offsetHeight - surface.offsetHeight,
    borderWidth: element.offsetWidth - element.clientWidth,
  };
  return { box, bounds };
}

function clampPosition() {
  if (nativeWindow) {
    nativeWidth.value = window.innerWidth;
    return;
  }
  const measured = measure();
  if (measured) layout.value = fitPlayerBox(layout.value ?? measured.box, measured.bounds);
}

async function getDesktopGeometry(): Promise<DesktopGeometry | null> {
  if (!nativeWindow) return null;
  try {
    const [monitor, position] = await Promise.all([currentMonitor(), nativeWindow.outerPosition()]);
    const measured = measure();
    if (!monitor || !measured || disposed) return null;
    const { position: origin, size } = monitor.workArea;
    const scale = monitor.scaleFactor;
    return {
      box: {
        x: (position.x - origin.x) / scale,
        y: (position.y - origin.y) / scale,
        width: window.innerWidth,
      },
      bounds: { ...measured.bounds, width: size.width / scale, height: size.height / scale },
      origin,
      scale,
    };
  } catch {
    return null;
  }
}

async function placeDesktopBox(box: PlayerBox, geometry: DesktopGeometry, generation: number) {
  if (!nativeWindow || disposed || generation !== gestureGeneration) return;
  nextNativeBounds = { box, geometry, generation };
  if (nativeBoundsWriting) return;
  nativeBoundsWriting = true;
  try {
    while (nextNativeBounds && !disposed) {
      const next = nextNativeBounds;
      nextNativeBounds = undefined;
      if (next.generation !== gestureGeneration) continue;
      const { scale, origin, bounds } = next.geometry;
      const { x, y, width } = next.box;
      const height = playerHeight(width, bounds);
      await nativeWindow.setSize(new PhysicalSize(Math.round(width * scale), Math.round(height * scale)));
      if (!disposed && next.generation === gestureGeneration) {
        await nativeWindow.setPosition(new PhysicalPosition(
          Math.round(origin.x + x * scale), Math.round(origin.y + y * scale),
        ));
      }
    }
  } catch {
    nextNativeBounds = undefined;
  } finally {
    nativeBoundsWriting = false;
  }
}

function startGesture(event: PointerEvent, corner?: PlayerCorner) {
  const control = event.currentTarget;
  if (event.button !== 0 || gesture || !(control instanceof HTMLElement)) return;
  const generation = ++gestureGeneration;
  if (nativeWindow && !corner) {
    void nativeWindow.startDragging().catch(() => {});
    return;
  }
  const measured = measure();
  if (!measured) return;
  gesture = {
    pointer: event.pointerId,
    generation,
    start: nativeWindow ? { x: event.screenX, y: event.screenY } : { x: event.clientX, y: event.clientY },
    box: layout.value ?? measured.box,
    corner,
    desktop: nativeWindow ? getDesktopGeometry() : undefined,
  };
  moving.value = true;
  if (control.tabIndex >= 0) control.focus({ preventScroll: true });
  control.setPointerCapture(event.pointerId);
}

function moveGesture(event: PointerEvent) {
  const active = gesture;
  if (active?.pointer !== event.pointerId) return;
  const { box, start, corner, desktop, generation } = active;
  if (desktop && corner) {
    const delta = { x: event.screenX - start.x, y: event.screenY - start.y };
    void desktop.then((geometry) => {
      if (!geometry) return;
      void placeDesktopBox(resizePlayerBox(geometry.box, corner, delta, geometry.bounds), geometry, generation);
    });
    return;
  }
  const measured = measure();
  if (!measured) return;
  const delta = { x: event.clientX - start.x, y: event.clientY - start.y };
  layout.value = corner
    ? resizePlayerBox(box, corner, delta, measured.bounds)
    : fitPlayerBox({ ...box, x: box.x + delta.x, y: box.y + delta.y }, measured.bounds);
}

function endGesture(event: PointerEvent) {
  if (gesture?.pointer !== event.pointerId) return;
  if (event.type === "pointerup") moveGesture(event);
  else gestureGeneration++;
  gesture = undefined;
  moving.value = false;
}

const directions: Record<string, PlayerPoint | undefined> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

function moveWithKeyboard(event: KeyboardEvent) {
  const direction = directions[event.key];
  if (!direction || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  event.stopPropagation();
  const step = event.shiftKey ? 48 : 12;
  const move = (box: PlayerBox, bounds: PlayerBounds) => fitPlayerBox({
    ...box, x: box.x + direction.x * step, y: box.y + direction.y * step,
  }, bounds);
  if (nativeWindow) {
    const generation = gestureGeneration;
    void getDesktopGeometry().then((geometry) => {
      if (!geometry || generation !== gestureGeneration) return;
      const { origin, scale } = geometry;
      const { x, y } = move(geometry.box, geometry.bounds);
      void nativeWindow.setPosition(new PhysicalPosition(
        Math.round(origin.x + x * scale), Math.round(origin.y + y * scale),
      )).catch(() => {});
    });
    return;
  }
  const measured = measure();
  if (!measured) return;
  const box = layout.value ?? measured.box;
  layout.value = move(box, measured.bounds);
}

const keyboardSizes: Record<string, number | undefined> = {
  ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1,
};

const resizeLimits = computed(() => {
  if (nativeWindow) {
    const measured = measure();
    if (!measured) return { min: nativeWidth.value, max: nativeWidth.value };
    const limits = playerWidthRange({ ...measured.bounds, width: screen.availWidth, height: screen.availHeight });
    return {
      min: Math.min(nativeWidth.value, Math.round(limits.min)),
      max: Math.max(nativeWidth.value, Math.round(limits.max)),
    };
  }
  const box = layout.value;
  const measured = box && measure();
  if (!box || !measured) return { min: defaultPlayerWidth, max: defaultPlayerWidth };
  const { bounds } = measured;
  const limit = resizePlayerBox(box, keyboardCorner, { x: -bounds.width, y: -bounds.height }, bounds);
  return { min: Math.round(playerWidthRange(bounds).min), max: Math.round(limit.width) };
});

function resizeWithKeyboard(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.target !== event.currentTarget) return;
  const direction = keyboardSizes[event.key];
  const toLimit = event.key === "Home" || event.key === "End";
  if (!direction && !toLimit) return;
  event.preventDefault();
  event.stopPropagation();
  const step = event.shiftKey ? 48 : 12;
  const grow = event.key === "End";
  const resize = (box: PlayerBox, bounds: PlayerBounds) => {
    const change = toLimit ? (grow ? -1 : 1) * bounds.width : -(direction ?? 0) * step;
    return resizePlayerBox(box, keyboardCorner, { x: change, y: change * 9 / 16 }, bounds);
  };
  if (nativeWindow) {
    const generation = gestureGeneration;
    void getDesktopGeometry().then((geometry) => {
      if (geometry) void placeDesktopBox(resize(geometry.box, geometry.bounds), geometry, generation);
    });
    return;
  }
  const measured = measure();
  if (!measured) return;
  layout.value = resize(layout.value ?? measured.box, measured.bounds);
}

function close() {
  emit("close");
  if (opener?.isConnected) opener.focus({ preventScroll: true });
}

async function openOnYouTube() {
  const source = video.value;
  if (!source) return;
  openError.value = false;
  const url = new URL("https://www.youtube.com/watch");
  url.searchParams.set("v", source.id);
  const seconds = playback.start(source);
  if (seconds) url.searchParams.set("t", String(seconds));
  try {
    await openUrl(url.href);
    if (video.value === source) close();
  } catch {
    if (video.value === source) openError.value = true;
  }
}

watch([video, () => props.scope], async ([next, scope], [previous, previousScope]) => {
  const request = ++playRequest;
  gestureGeneration++;
  if (scope !== previousScope) playback.clear();
  gesture = undefined;
  moving.value = false;
  openError.value = false;
  playerError.value = false;
  playerFrame.value = undefined;
  if (!next) return;
  if (nativeWindow && props.resumeSeconds !== undefined) {
    playback.update(next, { seconds: props.resumeSeconds, ended: false });
  }
  if (!previous) opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  void loadPlayer(next, request);
  await nextTick();
  if (request !== playRequest) return;
  clampPosition();
  if (!previous) handle.value?.focus({ preventScroll: true });
}, { immediate: true });
watch(errorMessage, clampPosition, { flush: "post" });

onMounted(() => {
  window.addEventListener("resize", clampPosition);
  window.addEventListener("message", savePlayerProgress);
});
onBeforeUnmount(() => {
  disposed = true;
  nextNativeBounds = undefined;
  playRequest++;
  window.removeEventListener("resize", clampPosition);
  window.removeEventListener("message", savePlayerProgress);
});
</script>

<template>
  <Teleport to="body">
    <Transition name="chat-player">
      <section
        v-if="video"
        id="team-chat-player"
        ref="panel"
        class="chat-video"
        :class="{ 'chat-video--moving': moving, 'chat-video--native': nativeWindow }"
        :style="placement"
        aria-label="YouTube resim içinde resim oynatıcı"
        @keydown.esc.stop.prevent="close"
      >
        <header class="chat-video-bar">
          <div
            ref="handle"
            class="chat-video-handle"
            tabindex="0"
            aria-label="Oynatıcıyı ok tuşlarıyla taşı"
            @keydown="moveWithKeyboard"
            @pointerdown="startGesture($event)"
            @pointermove="moveGesture"
            @pointerup="endGesture"
            @pointercancel="endGesture"
            @lostpointercapture="endGesture"
          >
            <Icon name="dots" :size="18" class="chat-video-grip" aria-hidden="true" />
            <span>YouTube</span>
          </div>
          <button
            type="button"
            class="chat-video-action"
            aria-label="YouTube’da aç"
            title="YouTube’da aç"
            @click="openOnYouTube"
          >
            <Icon name="external" :size="15" aria-hidden="true" />
          </button>
          <button type="button" class="chat-video-action" aria-label="Oynatıcıyı kapat" title="Kapat" @click="close">
            <Icon name="x" :size="17" aria-hidden="true" />
          </button>
        </header>
        <div ref="playerSurface" class="chat-video-surface">
          <iframe
            v-if="playerFrame"
            :key="playerFrame.request"
            ref="frame"
            class="chat-video-embed"
            :src="playerFrame.url"
            title="YouTube video oynatıcısı"
            referrerpolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowfullscreen
          />
          <div v-else class="chat-video-embed chat-video-placeholder" role="status">
            {{ playerError ? "Oynatıcı başlatılamadı." : "Video açılıyor…" }}
          </div>
        </div>
        <p v-if="errorMessage" class="chat-video-error" role="status">{{ errorMessage }}</p>
        <span
          v-for="corner in corners"
          :key="corner"
          class="chat-video-resize"
          :class="`chat-video-resize--${corner}`"
          :tabindex="corner === keyboardCorner ? 0 : undefined"
          :role="corner === keyboardCorner ? 'slider' : undefined"
          :aria-label="corner === keyboardCorner ? 'Oynatıcı boyutu' : undefined"
          :aria-hidden="corner !== keyboardCorner ? 'true' : undefined"
          :aria-valuenow="corner === keyboardCorner ? Math.round(nativeWindow ? nativeWidth : layout?.width ?? defaultPlayerWidth) : undefined"
          :aria-valuemin="corner === keyboardCorner ? resizeLimits.min : undefined"
          :aria-valuemax="corner === keyboardCorner ? resizeLimits.max : undefined"
          title="Oynatıcı boyutunu değiştir"
          @pointerdown="startGesture($event, corner)"
          @pointermove="moveGesture"
          @pointerup="endGesture"
          @pointercancel="endGesture"
          @lostpointercapture="endGesture"
          @keydown="resizeWithKeyboard"
        />
      </section>
    </Transition>
  </Teleport>
</template>

<style scoped>
.chat-video {
  position: fixed;
  z-index: 50;
  right: min(28vw, 400px);
  bottom: 20px;
  width: min(480px, calc(100vw - 32px));
  overflow: hidden;
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-card);
  color: var(--c-text);
  box-shadow: 0 12px 34px var(--heavy-shadow);
}
.chat-video-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 40px;
  padding: 4px 4px;
  border-bottom: 1px solid var(--c-border);
}
.chat-video--native {
  inset: 0;
  display: flex;
  flex-direction: column;
  width: 100%;
  border-radius: 0;
  box-shadow: none;
}
.chat-video--native .chat-video-bar { flex: none; }
.chat-video--native .chat-video-surface {
  display: grid;
  flex: 1;
  min-height: 0;
  place-items: center;
  container-type: size;
  background: #000;
}
.chat-video--native .chat-video-embed {
  height: 100%;
}
@supports (width: 1cqh) {
  .chat-video--native .chat-video-embed {
    height: auto;
    width: min(100%, calc(100cqh * 16 / 9));
  }
}
.chat-video-handle {
  display: flex;
  flex: 1;
  align-items: center;
  align-self: stretch;
  gap: 8px;
  min-width: 0;
  padding: 0 8px;
  border-radius: var(--bl-border-radius-m);
  font-size: var(--bl-font-size-m);
  font-weight: var(--bl-font-weight-semibold);
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.chat-video--moving .chat-video-handle { cursor: grabbing; }
.chat-video-grip { color: var(--c-faint); }
.chat-video-action {
  display: grid;
  flex: none;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: var(--bl-border-radius-m);
  background: transparent;
  color: var(--c-mid);
  cursor: pointer;
}
.chat-video-action:hover { background: var(--c-hover); color: var(--c-text); }
.chat-video-action:focus-visible,
.chat-video-resize:focus-visible,
.chat-video-handle:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.chat-video-embed {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  border: 0;
  background: #000;
}
.chat-video--moving .chat-video-surface { pointer-events: none; }
.chat-video-resize {
  position: absolute;
  display: grid;
  place-items: center;
  width: 17px;
  height: 17px;
  border-radius: var(--bl-border-radius-m);
  color: var(--c-faint);
  touch-action: none;
  user-select: none;
}
.chat-video-resize::after {
  width: 7px;
  height: 7px;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  border-bottom-right-radius: 2px;
  content: "";
  transform: rotate(var(--corner-rotation));
}
.chat-video-resize:hover, .chat-video-resize:focus-visible { color: var(--accent); }
.chat-video-resize--nw { top: 0; left: 0; cursor: nwse-resize; --corner-rotation: 180deg; }
.chat-video-resize--ne { top: 0; right: 0; cursor: nesw-resize; --corner-rotation: -90deg; }
.chat-video-resize--sw { bottom: 0; left: 0; cursor: nesw-resize; --corner-rotation: 90deg; }
.chat-video-resize--se { bottom: 0; right: 0; cursor: nwse-resize; --corner-rotation: 0deg; }
.chat-video-placeholder { display: grid; place-items: center; color: #ddd; font-size: var(--bl-font-size-m); }
.chat-video-error {
  margin: 0;
  padding: 8px 12px;
  font-size: var(--bl-font-size-s);
  color: var(--warn-text);
}
.chat-player-enter-active, .chat-player-leave-active {
  transition: opacity var(--slide-duration) var(--slide-easing), transform var(--slide-duration) var(--slide-easing);
}
.chat-player-enter-from, .chat-player-leave-to { opacity: 0; transform: translateY(7px); }
.chat-player-leave-active { pointer-events: none; }
@media (max-width: 760px) { .chat-video:not(.chat-video--native) { right: 16px; } }
@media (prefers-reduced-motion: reduce) {
  .chat-player-enter-active, .chat-player-leave-active { transition: none; }
  .chat-player-enter-from, .chat-player-leave-to { transform: none; }
}
</style>
