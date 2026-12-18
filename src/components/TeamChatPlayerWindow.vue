<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { YouTubeVideo } from "../teamChatLinks";
import TeamChatPlayer from "./TeamChatPlayer.vue";

type PlayerState = {
  requestId: number;
  videoId: string;
  startSeconds: number;
  resumeSeconds: number;
  dark: boolean;
};

const state = shallowRef<PlayerState | null>(null);
const closing = shallowRef<number>();
const status = shallowRef("");
const video = computed<YouTubeVideo | null>((previous) => {
  const current = state.value;
  if (!current) return null;
  if (previous?.id === current.videoId && previous.startSeconds === current.startSeconds) return previous;
  return { id: current.videoId, startSeconds: current.startSeconds };
});
let stateRead = 0;
let unlisten: UnlistenFn | undefined;
let disposed = false;

async function refreshState() {
  const read = ++stateRead;
  try {
    const current = await invoke<PlayerState | null>("team_chat_pip_state");
    if (disposed || read !== stateRead) return;
    state.value = current;
    status.value = "";
    if (current) document.documentElement.dataset.theme = current.dark ? "dark" : "light";
  } catch {
    if (!disposed && read === stateRead) status.value = "Mini oynatıcı yüklenemedi.";
  }
}

function recordProgress(progress: { seconds: number; ended: boolean }) {
  const requestId = state.value?.requestId;
  if (requestId === undefined) return;
  void invoke("team_chat_pip_progress", { ...progress, requestId }).catch(() => {});
}

async function closePlayer() {
  const requestId = state.value?.requestId;
  if (requestId === undefined || closing.value === requestId) return;
  closing.value = requestId;
  await nextTick();
  try {
    await invoke("team_chat_pip_close", { requestId });
  } catch {
    if (state.value?.requestId === requestId) {
      closing.value = undefined;
      status.value = "Mini oynatıcı kapatılamadı. Tekrar deneyin.";
    }
  }
}

onMounted(async () => {
  try {
    const stop = await listen("team-chat-pip-state", () => { void refreshState(); }, {
      target: getCurrentWindow().label,
    });
    if (disposed) {
      stop();
      return;
    }
    unlisten = stop;
  } catch {
    if (disposed) return;
    status.value = "Mini oynatıcı yüklenemedi.";
  }
  await refreshState();
});

onBeforeUnmount(() => {
  disposed = true;
  unlisten?.();
});
</script>

<template>
  <div class="player-window">
    <TeamChatPlayer
      v-if="state && state.requestId !== closing"
      :key="state.requestId"
      :video="video"
      :scope="String(state.requestId)"
      :resume-seconds="state.resumeSeconds"
      :error="status"
      native-window
      @progress="recordProgress"
      @close="closePlayer"
    />
    <p v-else-if="status" class="player-window-error" role="status">{{ status }}</p>
  </div>
</template>

<style scoped>
.player-window { height: 100%; background: #000; }
.player-window-error {
  display: grid;
  height: 100%;
  place-items: center;
  margin: 0;
  color: #ddd;
  font-size: var(--bl-font-size-m);
}
</style>
