<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import Icon from "./Icon.vue";

const props = defineProps<{ video: { id: string; startSeconds: number } | null }>();
const emit = defineEmits<{ close: [] }>();

type Position = { x: number; y: number };
const inset = 16;
const panel = ref<HTMLElement>();
const handle = ref<HTMLElement>();
const position = ref<Position>();
const moving = ref(false);
const openError = ref(false);
const playerFrame = ref("");
const playerError = ref(false);
let drag: { pointer: number; offset: Position } | undefined;
let opener: HTMLElement | undefined;

const video = computed(() => {
  const source = props.video;
  if (!source || !/^[\w-]{11}$/.test(source.id)) return null;
  const start = Number.isSafeInteger(source.startSeconds) && source.startSeconds > 0
    ? Math.min(source.startSeconds, 0xFFFF_FFFF)
    : 0;
  const embed = new URL(`https://www.youtube-nocookie.com/embed/${source.id}`);
  embed.searchParams.set("autoplay", "1");
  embed.searchParams.set("playsinline", "1");
  const watch = new URL("https://www.youtube.com/watch");
  watch.searchParams.set("v", source.id);
  if (start) {
    embed.searchParams.set("start", String(start));
    watch.searchParams.set("t", String(start));
  }
  return { id: source.id, start, embed: embed.href, watch: watch.href };
});

const placement = computed(() => position.value
  ? { left: `${position.value.x}px`, top: `${position.value.y}px`, right: "auto", bottom: "auto" }
  : undefined);

function place(x: number, y: number) {
  const box = panel.value?.getBoundingClientRect();
  if (!box) return;
  position.value = {
    x: Math.max(inset, Math.min(x, window.innerWidth - box.width - inset)),
    y: Math.max(inset, Math.min(y, window.innerHeight - box.height - inset)),
  };
}

function clampPosition() {
  if (position.value) place(position.value.x, position.value.y);
}

function startDrag(event: PointerEvent) {
  if (event.button !== 0 || drag || !panel.value || !handle.value) return;
  const box = panel.value.getBoundingClientRect();
  drag = {
    pointer: event.pointerId,
    offset: { x: event.clientX - box.left, y: event.clientY - box.top },
  };
  moving.value = true;
  handle.value.focus({ preventScroll: true });
  handle.value.setPointerCapture(event.pointerId);
}

function moveDrag(event: PointerEvent) {
  if (drag?.pointer !== event.pointerId) return;
  place(event.clientX - drag.offset.x, event.clientY - drag.offset.y);
}

function endDrag(event: PointerEvent) {
  if (drag?.pointer !== event.pointerId) return;
  drag = undefined;
  moving.value = false;
}

const directions: Record<string, Position | undefined> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

function moveWithKeyboard(event: KeyboardEvent) {
  const direction = directions[event.key];
  const box = direction && panel.value?.getBoundingClientRect();
  if (!box || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  event.stopPropagation();
  const step = event.shiftKey ? 48 : 12;
  place(box.left + direction.x * step, box.top + direction.y * step);
}

function close() {
  emit("close");
  if (opener?.isConnected) opener.focus({ preventScroll: true });
}

async function openOnYouTube() {
  const source = video.value;
  if (!source) return;
  openError.value = false;
  try {
    await openUrl(source.watch);
    if (video.value === source) close();
  } catch {
    if (video.value === source) openError.value = true;
  }
}

watch(video, async (next, previous) => {
  drag = undefined;
  moving.value = false;
  openError.value = false;
  playerError.value = false;
  playerFrame.value = "";
  if (!next) return;
  if (!previous) opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  if (/^https?:$/.test(window.location.protocol)) {
    playerFrame.value = next.embed;
  } else {
    void invoke<string>("team_chat_video_embed", { videoId: next.id, startSeconds: next.start })
      .then((url) => { if (video.value === next) playerFrame.value = url; })
      .catch(() => { if (video.value === next) playerError.value = true; });
  }
  await nextTick();
  clampPosition();
  if (!previous) handle.value?.focus({ preventScroll: true });
}, { immediate: true });

onMounted(() => window.addEventListener("resize", clampPosition));
onBeforeUnmount(() => window.removeEventListener("resize", clampPosition));
</script>

<template>
  <Teleport to="body">
    <Transition name="chat-player">
      <section
        v-if="video"
        id="team-chat-player"
        ref="panel"
        class="chat-video"
        :class="{ 'chat-video--moving': moving }"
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
            @pointerdown="startDrag"
            @pointermove="moveDrag"
            @pointerup="endDrag"
            @pointercancel="endDrag"
            @lostpointercapture="endDrag"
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
        <iframe
          v-if="playerFrame"
          :key="playerFrame"
          class="chat-video-embed"
          :src="playerFrame"
          title="YouTube video oynatıcısı"
          referrerpolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowfullscreen
        />
        <div v-else class="chat-video-embed chat-video-placeholder" role="status">
          {{ playerError ? "Oynatıcı başlatılamadı." : "Video açılıyor…" }}
        </div>
        <p v-if="openError" class="chat-video-error" role="status">YouTube tarayıcıda açılamadı.</p>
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
  border-radius: 14px;
  background: var(--c-card);
  color: var(--c-text);
  box-shadow: 0 12px 34px var(--heavy-shadow);
}
.chat-video-bar {
  display: flex;
  align-items: center;
  gap: 3px;
  min-height: 40px;
  padding: 4px 5px;
  border-bottom: 1px solid var(--c-border);
}
.chat-video-handle {
  display: flex;
  flex: 1;
  align-items: center;
  align-self: stretch;
  gap: 7px;
  min-width: 0;
  padding: 0 6px;
  border-radius: 7px;
  font-size: 13px;
  font-weight: 600;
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
  border-radius: 7px;
  background: transparent;
  color: var(--c-mid);
  cursor: pointer;
}
.chat-video-action:hover { background: var(--c-hover); color: var(--c-text); }
.chat-video-action:focus-visible,
.chat-video-handle:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.chat-video-embed {
  display: block;
  width: 100%;
  min-height: 200px;
  aspect-ratio: 16 / 9;
  border: 0;
  background: #000;
}
.chat-video-placeholder { display: grid; place-items: center; color: #ddd; font-size: 13px; }
.chat-video-error {
  margin: 0;
  padding: 7px 11px;
  font-size: 12px;
  color: var(--warn-text);
}
.chat-player-enter-active, .chat-player-leave-active {
  transition: opacity var(--slide-duration) var(--slide-easing), transform var(--slide-duration) var(--slide-easing);
}
.chat-player-enter-from, .chat-player-leave-to { opacity: 0; transform: translateY(7px); }
.chat-player-leave-active { pointer-events: none; }
@media (max-width: 760px) { .chat-video { right: 16px; } }
@media (prefers-reduced-motion: reduce) {
  .chat-player-enter-active, .chat-player-leave-active { transition: none; }
  .chat-player-enter-from, .chat-player-leave-to { transform: none; }
}
</style>
