<script setup lang="ts">
import { invoke } from "@tauri-apps/api/core";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useStore } from "../store";
import { downloadChatAttachment, type ChatAttachment } from "../teamChatAttachments";
import { teamAccessIssue, teamClient, teamProject, teamReachable, teamUser, teamWorkspace } from "../teamConnection";
import Icon from "./Icon.vue";
import ModalShell from "./ModalShell.vue";
import TeamChatPdfPreview from "./TeamChatPdfPreview.vue";

const props = defineProps<{ file: ChatAttachment; messageId: string; workspace: string; sender: string }>();
const store = useStore();
const card = ref<HTMLButtonElement | null>(null);
const previewContent = ref<HTMLElement | null>(null);
const saveButton = ref<HTMLButtonElement | null>(null);
const previewOpen = ref(false);
const content = shallowRef<Blob | null>(null);
const source = ref("");
const visible = ref(false);
const loading = ref(false);
const saving = ref(false);
const loadError = ref("");
const imageError = ref(false);
const saveNotice = ref("");
const image = computed(() => props.file.mime.startsWith("image/"));
const sizeFormat = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
const fileSize = computed(() => props.file.bytes >= 1_048_576
  ? `${sizeFormat.format(props.file.bytes / 1_048_576)} MB`
  : `${sizeFormat.format(props.file.bytes / 1024)} KB`);
const scope = computed(() => teamWorkspace.value === props.workspace && teamUser.value && !teamAccessIssue.value
  ? `${teamProject.value}/${teamUser.value}/${props.workspace}`
  : "");
let observer: IntersectionObserver | undefined;
let downloadAbort: AbortController | undefined;
let activeRequest: Promise<Blob | null> | undefined;

onMounted(() => {
  if (!card.value) return;
  if (!("IntersectionObserver" in window)) {
    visible.value = true;
    return;
  }
  observer = new IntersectionObserver((entries) => {
    if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
    visible.value = true;
    observer?.disconnect();
  }, { root: card.value.closest(".message-pane"), rootMargin: "80px" });
  observer.observe(card.value);
});

function resetAttachment() {
  downloadAbort?.abort();
  downloadAbort = undefined;
  if (source.value) URL.revokeObjectURL(source.value);
  previewOpen.value = false;
  content.value = null;
  source.value = "";
  activeRequest = undefined;
  loading.value = false;
  saving.value = false;
  loadError.value = "";
  imageError.value = false;
  saveNotice.value = "";
}

watch(scope, resetAttachment, { flush: "sync" });
onBeforeUnmount(() => {
  observer?.disconnect();
  resetAttachment();
});

function obtainFile(): Promise<Blob | null> {
  if (content.value) return Promise.resolve(content.value);
  if (activeRequest) return activeRequest;
  const client = teamClient.value;
  if (!client || !scope.value || teamReachable.value === false) return Promise.reject(new Error("Bağlantı gerekli"));
  const abort = new AbortController();
  downloadAbort = abort;
  loading.value = true;
  activeRequest = downloadChatAttachment(client, {
    workspace: props.workspace, sender: props.sender, message: props.messageId,
  }, props.file, abort.signal).then((blob) => {
    if (abort.signal.aborted || !scope.value) return null;
    if (image.value) source.value = URL.createObjectURL(blob);
    content.value = blob;
    return blob;
  }).finally(() => {
    if (downloadAbort !== abort) return;
    downloadAbort = undefined;
    activeRequest = undefined;
    loading.value = false;
  });
  return activeRequest;
}

watch([visible, teamClient, teamReachable, scope], ([inView, client, reachable, key]) => {
  if (image.value && inView && client && reachable !== false && key) {
    void obtainFile().catch(() => {});
  }
});

async function loadPreview() {
  const key = scope.value;
  loadError.value = "";
  try {
    await obtainFile();
  } catch {
    if (previewOpen.value && scope.value === key) {
      loadError.value = teamReachable.value === false
        ? "Önizleme için bağlantı gerekli. Bağlantı geldiğinde tekrar deneyin."
        : "Dosya alınamadı. Tekrar deneyin.";
    }
  }
}

function openPreview() {
  saveNotice.value = "";
  previewOpen.value = true;
  void loadPreview();
}

function closePreview() {
  if (!saving.value) previewOpen.value = false;
}

watch(previewOpen, (open, _previous, onCleanup) => {
  if (!open) return;
  const dialog = previewContent.value?.closest<HTMLElement>('[role="dialog"]');
  if (!dialog) return;
  const app = document.getElementById("app");
  const wasInert = app?.inert ?? false;
  dialog.setAttribute("aria-modal", "true");
  dialog.tabIndex = -1;
  dialog.focus({ preventScroll: true });
  const onKeydown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      closePreview();
    } else if (event.key === "Tab") {
      const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), bl-button:not([disabled]):not([loading]), bl-select:not([disabled]), bl-input:not([disabled]), bl-textarea:not([disabled]), bl-checkbox:not([disabled]), [tabindex="0"]')];
      const focused = controls.indexOf(document.activeElement as HTMLElement);
      if (focused >= 0 && (event.shiftKey ? focused > 0 : focused < controls.length - 1)) return;
      event.preventDefault();
      controls[event.shiftKey ? controls.length - 1 : 0]?.focus();
    }
  };
  dialog.addEventListener("keydown", onKeydown);
  onCleanup(() => {
    dialog.removeEventListener("keydown", onKeydown);
    if (app) app.inert = wasInert;
    void nextTick(() => {
      if (scope.value && card.value?.isConnected) card.value.focus({ preventScroll: true });
    });
  });
}, { flush: "post" });

async function saveAttachment() {
  const blob = content.value;
  const name = props.file.name;
  if (!blob || !scope.value || saving.value) return;
  saving.value = true;
  saveNotice.value = "";
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (content.value !== blob || !scope.value) return;
    const saved = await invoke<boolean>("save_chat_attachment", bytes, {
      headers: { "X-Attachment-Name": encodeURIComponent(name) },
    });
    if (saved && content.value === blob) {
      saveNotice.value = "Dosya indirildi.";
      store.toast(`${name} indirildi.`, "ok");
    }
  } catch {
    if (content.value === blob) {
      saveNotice.value = "Dosya kaydedilemedi. Tekrar deneyin.";
      store.toast(saveNotice.value, "error");
    }
  } finally {
    if (content.value === blob) {
      saving.value = false;
      void nextTick(() => saveButton.value?.focus({ preventScroll: true }));
    }
  }
}
</script>

<template>
  <div class="attachment">
    <button
      ref="card"
      type="button"
      class="file-card"
      :aria-label="`${file.name} dosyasını görüntüle`"
      aria-haspopup="dialog"
      :aria-busy="image && loading"
      @click="openPreview"
    >
      <span v-if="image" class="image-frame">
        <img v-if="source" :src="source" alt="" />
        <Icon v-else :name="loading ? 'loader' : 'image'" :size="19" :class="{ spin: loading }" aria-hidden="true" />
      </span>
      <span class="file-line">
        <Icon v-if="!image" name="fileText" :size="18" aria-hidden="true" />
        <span class="file-details">
          <strong :title="file.name">{{ file.name }}</strong>
          <small>{{ image ? "Görsel" : "PDF" }} · {{ fileSize }}</small>
        </span>
        <Icon name="eye" :size="15" aria-hidden="true" />
      </span>
    </button>
  </div>
  <Teleport to="body">
    <ModalShell
      :open="previewOpen"
      :label="`${file.name} önizlemesi`"
      :title="file.name"
      :icon="image ? 'image' : 'fileText'"
      :sub="`${image ? 'Görsel' : 'PDF'} · ${fileSize}`"
      :width="880"
      :closable="!saving"
      scroll
      @close="closePreview"
    >
      <div ref="previewContent" class="attachment-viewer">
        <div v-if="loading || (!content && !loadError)" class="preview-state" role="status">
          <Icon name="loader" :size="20" class="spin" aria-hidden="true" />
          Dosya açılıyor…
        </div>
        <div v-else-if="loadError" class="preview-state">
          <p role="status">{{ loadError }}</p>
          <bl-button variant="secondary" kind="neutral" @bl-click="loadPreview">Tekrar dene</bl-button>
        </div>
        <template v-else-if="image">
          <p v-if="imageError" class="preview-state" role="status">Görsel görüntülenemedi.</p>
          <img v-else :src="source" :alt="file.name" class="full-image" @error="imageError = true" />
        </template>
        <TeamChatPdfPreview v-else-if="content" :blob="content" />
      </div>
      <template #footer>
        <bl-button variant="secondary" kind="neutral" :disabled="saving" @bl-click="closePreview">Kapat</bl-button>
        <bl-button ref="saveButton" icon="download" class="save-file" :disabled="!content || saving" @bl-click="saveAttachment" :loading="saving">{{ saving ? "Kaydediliyor…" : "İndir" }}</bl-button>
        <span class="save-announcement" role="status">{{ saveNotice }}</span>
      </template>
    </ModalShell>
  </Teleport>
</template>

<style scoped>
.attachment { min-width: 0; }
.file-card {
  display: block;
  width: 100%;
  overflow: hidden;
  padding: 0;
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-card);
  color: var(--c-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.file-card:hover { border-color: var(--accent); }
.image-frame {
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 9;
  border-bottom: 1px solid var(--c-border);
  background: var(--c-list);
  color: var(--c-mid);
}
.image-frame img { width: 100%; height: 100%; min-height: 0; object-fit: contain; }
.file-line { display: flex; align-items: center; gap: 8px; padding: 8px 8px; }
.file-line :is(svg, bl-icon) { flex: none; color: var(--c-mid); }
.file-details { display: grid; flex: 1; min-width: 0; }
.file-details strong { overflow: hidden; font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-semibold); text-overflow: ellipsis; white-space: nowrap; }
.file-details small { color: var(--c-mid); font-size: var(--bl-font-size-xs); }
.attachment-viewer {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: clamp(220px, calc(86vh - 168px), 720px);
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-list);
  overflow: hidden;
}
.full-image {
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: 12px;
  object-fit: contain;
}
.preview-state {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 12px;
  color: var(--c-mid);
  text-align: center;
  font-size: var(--bl-font-size-m);
}
.preview-state p { margin: 0; }
.save-file { margin-inline-start: auto; }
.save-announcement {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (max-height: 580px) {
  .attachment-viewer { height: max(120px, calc(86vh - 168px)); }
}
@media (prefers-reduced-motion: reduce) {
  .spin { animation: none; }
}
</style>
