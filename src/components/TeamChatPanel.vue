<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowReactive, watch } from "vue";
import { useTeamChat, type TeamAvailability } from "../teamChat";
import { teamAccessIssue, teamProject, teamUser, teamWorkspace } from "../teamConnection";
import { refreshTeamAvatars, teamAvatarOnline, teamAvatarSources } from "../teamProfile";
import { chatAttachmentAccept, maxChatAttachments, prepareChatAttachment, type PendingChatAttachment } from "../teamChatAttachments";
import type { YouTubeVideo } from "../teamChatLinks";
import type { ChatProduct } from "../teamChatProduct";
import type { ChatProductRecipient } from "../teamChatProductShare";
import Icon from "./Icon.vue";
import TeamAvatar from "./TeamAvatar.vue";
import TeamChatAttachment from "./TeamChatAttachment.vue";
import TeamChatEmojiPicker from "./TeamChatEmojiPicker.vue";
import TeamChatMessageContent from "./TeamChatMessageContent.vue";

const props = defineProps<{ open: boolean; pinned?: boolean }>();
const emit = defineEmits<{
  "update:open": [boolean];
  "update:pinned": [boolean];
  "unread-change": [total: number];
  "incoming-message": [notice: { id: string; senderId: string; senderName: string }];
  "play-video": [video: YouTubeVideo];
}>();
const pinLabel = computed(() => props.pinned ? "Sabitlemeyi kaldır" : "Sabitle");
const messagePane = ref<HTMLElement | null>(null);
let readingMember: string | undefined;

function isReading(memberId: string) {
  const pane = messagePane.value;
  return props.open && readingMember === memberId && pane?.dataset.chatMember === memberId
    && pane.isConnected && pane.clientHeight > 0 && !pane.closest("[inert]")
    && pane.getAttribute("aria-busy") !== "true" && nearLatest()
    && typeof document !== "undefined" && document.visibilityState === "visible" && document.hasFocus();
}

const {
  members, selectedMember, messages, availability, loadingMessages, syncingMessages, loadingOlder, hasOlder, sending, error,
  unreadTotal, unreadByMember, incomingNotice, markRead,
  memberStatusAvailable, memberStatusSaving, memberStatusError, setMemberStatus,
  selectMember, backToMembers, loadOlder, sendMessage, shareProduct, retry,
} = useTeamChat({ isReading });
type ChatMember = (typeof members.value)[number];

const presenceLabels = {
  online: "Çevrimiçi",
  offline: "Çevrimdışı",
  unknown: "Durum bilinmiyor",
};
const statusLabels = {
  available: "Müsait",
  busy: "Meşgul",
  in_meeting: "Toplantıda",
  on_break: "Molada",
} satisfies Record<TeamAvailability, string>;
const statusChoices = Object.entries(statusLabels);
const maxLength = 2000;
const closeButton = ref<HTMLButtonElement | null>(null);
const backButton = ref<HTMLButtonElement | null>(null);
const memberList = ref<HTMLElement | null>(null);
const historyButton = ref<HTMLButtonElement | null>(null);
const drafts = reactive(new Map<string, string>());
const stagedFiles = shallowReactive(new Map<string, readonly PendingChatAttachment[]>());
const fileInput = ref<HTMLInputElement | null>(null);
const preparingFiles = ref(false);
/** bl-textarea; imleç konumu için içindeki yerel alana `validationTarget` ile ulaşılır. */
const composerInput = ref<(HTMLElement & { validationTarget?: HTMLTextAreaElement }) | null>(null);
const emojiTool = ref<HTMLElement | null>(null);
const emojiButton = ref<HTMLButtonElement | null>(null);
const emojiOpen = ref(false);
const newMessage = ref(false);
const sendError = ref("");
const latestNotice = ref("");
const requestedStatus = ref<TeamAvailability | null>(null);
const scopeVersion = ref(0);
const leavingSurfaces = new Set<HTMLElement>();
const composingInputs = new WeakSet<EventTarget>();

watch([teamProject, teamUser, teamWorkspace], () => {
  scopeVersion.value += 1;
  for (const surface of leavingSurfaces) surface.style.display = "none";
  drafts.clear();
  stagedFiles.clear();
  preparingFiles.value = false;
  emojiOpen.value = false;
  sendError.value = "";
  requestedStatus.value = null;
}, { flush: "sync" });
watch([() => props.open, teamAvatarOnline, teamProject, teamUser, teamWorkspace], ([open, online]) => {
  if (open && online) void refreshTeamAvatars();
}, { immediate: true });

const draft = computed({
  get: () => drafts.get(selectedMember.value?.id ?? "") ?? "",
  set: (text: string) => {
    if (selectedMember.value) drafts.set(selectedMember.value.id, text);
    sendError.value = "";
  },
});

const selectedMemberId = computed(() => selectedMember.value?.id);
const composerId = computed(() => `team-chat-message-${scopeVersion.value}-${selectedMemberId.value}`);
const outgoingFiles = computed(() => stagedFiles.get(selectedMemberId.value ?? "") ?? []);
const draftLength = computed(() => [...draft.value].length);
const lastMessage = computed(() => messages.value[messages.value.length - 1]);
const canSendToConversation = computed(() => availability.value === "online" && !sending.value && !preparingFiles.value);
const canSend = computed(() => canSendToConversation.value &&
  draftLength.value <= maxLength && Boolean(draft.value.trim() || outgoingFiles.value.length));
const productShareTarget = computed<ChatProductRecipient | null>(() => {
  const member = selectedMember.value;
  const workspace = teamWorkspace.value;
  if (!props.open || !member || !workspace || teamAccessIssue.value) return null;
  return {
    id: member.id, name: member.name, workspace, scopeVersion: scopeVersion.value,
    canSend: canSendToConversation.value,
  };
});
const visibleError = computed(() => error.value || sendError.value);
const showConnection = computed(() => availability.value === "offline"
  || (availability.value === "unavailable" && !visibleError.value));
const unreadBadge = (memberId: string) => Math.min(100, unreadByMember.value.get(memberId) ?? 0);
watch(selectedMemberId, (memberId) => { readingMember = memberId; }, { immediate: true, flush: "sync" });
watch(unreadTotal, (total) => emit("unread-change", total), { immediate: true });
watch(incomingNotice, (notice) => { if (notice) emit("incoming-message", notice); }, { flush: "sync" });
watch(loadingMessages, (busy) => { if (!busy) markVisibleConversationRead(); }, { flush: "post" });

onMounted(() => {
  document.addEventListener("visibilitychange", markVisibleConversationRead);
  document.addEventListener("pointerdown", dismissEmojiOutside);
  document.addEventListener("focusin", dismissEmojiOutside);
  window.addEventListener("focus", markVisibleConversationRead);
});
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", markVisibleConversationRead);
  document.removeEventListener("pointerdown", dismissEmojiOutside);
  document.removeEventListener("focusin", dismissEmojiOutside);
  window.removeEventListener("focus", markVisibleConversationRead);
  emit("unread-change", 0);
});
const dayFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });
const timeFormat = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });
const lastSeenFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const messageRows = computed(() => {
  let previousDay = "";
  return messages.value.map((message) => {
    const date = new Date(message.createdAt);
    const valid = Number.isFinite(date.valueOf());
    const day = valid ? dayFormat.format(date) : "";
    const dayHeading = day !== previousDay ? day : "";
    previousDay = day;
    return { ...message, dayHeading, time: valid ? timeFormat.format(date) : "", receipt: message.mine ? receiptOf(message) : null };
  });
});

type Receipt = { state: "sent" | "delivered" | "read"; label: string; tip: string };
/** Mesajla aynı gün olan zaman yalnızca saat olarak yazılır; ipucu kısa kalır. */
function receiptTime(value: string | null, sentAt: string) {
  const date = value ? new Date(value) : null;
  if (!date || !Number.isFinite(date.valueOf())) return "";
  return dayFormat.format(date) === dayFormat.format(new Date(sentAt)) ? timeFormat.format(date) : lastSeenFormat.format(date);
}
/** WhatsApp benzeri: tek tik gönderildi, çift gri tik iletildi, çift mavi tik okundu. */
function receiptOf(message: { createdAt: string; deliveredAt: string | null; readAt: string | null }): Receipt {
  const lines = [`Gönderildi ${receiptTime(message.createdAt, message.createdAt)}`];
  if (message.deliveredAt) lines.push(`İletildi ${receiptTime(message.deliveredAt, message.createdAt)}`);
  if (message.readAt) lines.push(`Okundu ${receiptTime(message.readAt, message.createdAt)}`);
  const state = message.readAt ? "read" : message.deliveredAt ? "delivered" : "sent";
  const label = state === "read" ? "Okundu" : state === "delivered" ? "İletildi" : "Gönderildi";
  return { state, label, tip: lines.join(" · ") };
}

function onlineStatus(member: ChatMember) {
  return member.presence === "online" && memberStatusAvailable.value ? member.status : undefined;
}

function memberStatusLabel(member: ChatMember) {
  const status = onlineStatus(member);
  return status ? statusLabels[status] : presenceLabels[member.presence];
}

function showLastSeen(member: ChatMember) {
  return member.presence !== "online" && (memberStatusAvailable.value || Boolean(member.lastSeenAt));
}

function lastSeenText(value: string | null) {
  const date = new Date(value ?? "");
  return Number.isFinite(date.getTime()) ? lastSeenFormat.format(date) : "";
}

async function changeStatus(selected: unknown) {
  const value = String(selected ?? "") as TeamAvailability;
  if (!memberStatusAvailable.value || requestedStatus.value || memberStatusSaving.value || availability.value !== "online"
    || !Object.prototype.hasOwnProperty.call(statusLabels, value)) return;
  const scope = scopeVersion.value;
  requestedStatus.value = value;
  try {
    await setMemberStatus(value);
  } finally {
    if (scope === scopeVersion.value) requestedStatus.value = null;
  }
}

function close() {
  emit("update:open", false);
}

function onPanelEscape() {
  if (!emojiOpen.value) close();
  else {
    emojiOpen.value = false;
    emojiButton.value?.focus();
  }
}

function dismissEmojiOutside(event: Event) {
  if (emojiOpen.value && event.target instanceof Node && !emojiTool.value?.contains(event.target)) emojiOpen.value = false;
}

async function toggleEmoji() {
  emojiOpen.value = !emojiOpen.value;
  if (!emojiOpen.value) return;
  await nextTick();
  emojiTool.value?.querySelector<HTMLButtonElement>("[data-emoji-option]")?.focus();
}

async function insertEmoji(emoji: string) {
  const input = composerInput.value;
  if (!input) return;
  const field = input.validationTarget;
  const start = field?.selectionStart ?? draft.value.length;
  const end = field?.selectionEnd ?? draft.value.length;
  const updated = draft.value.slice(0, start) + emoji + draft.value.slice(end);
  if ([...updated].length > maxLength) {
    sendError.value = "Mesaj en fazla 2.000 karakter olabilir.";
    return;
  }
  draft.value = updated;
  emojiOpen.value = false;
  await nextTick();
  if (composerInput.value !== input) return;
  input.focus();
  input.validationTarget?.setSelectionRange(start + emoji.length, start + emoji.length);
}

async function addAttachments(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  const member = selectedMemberId.value;
  if (!member || !files.length || preparingFiles.value || sending.value) return;
  const scope = scopeVersion.value;
  const existing = outgoingFiles.value;
  const room = maxChatAttachments - existing.length;
  let feedback = files.length > room ? `Bir mesaja en fazla ${maxChatAttachments} dosya eklenebilir.` : "";
  const next = [...existing];
  preparingFiles.value = true;
  try {
    for (const file of files.slice(0, room)) {
      try {
        next.push(await prepareChatAttachment(file));
      } catch (error) {
        feedback ||= error instanceof Error ? error.message : "Dosya eklenemedi.";
      }
      if (scope !== scopeVersion.value) return;
    }
    stagedFiles.set(member, next);
    if (member === selectedMemberId.value) sendError.value = feedback;
  } finally {
    if (scope === scopeVersion.value) preparingFiles.value = false;
  }
}

function removeAttachment(id: string) {
  const member = selectedMemberId.value;
  if (!member || sending.value || preparingFiles.value) return;
  stagedFiles.set(member, outgoingFiles.value.filter((file) => file.id !== id));
  sendError.value = "";
}

function deactivateLeavingSurface(surface: Element) {
  if (!(surface instanceof HTMLElement)) return;
  leavingSurfaces.add(surface);
  surface.inert = true;
  if (surface.dataset.chatScope !== String(scopeVersion.value)) surface.style.display = "none";
}

function finishLeavingSurface(surface: Element) {
  if (surface instanceof HTMLElement) leavingSurfaces.delete(surface);
}

function nearLatest() {
  const pane = messagePane.value;
  return !pane || pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 16;
}

function markVisibleConversationRead() {
  const memberId = selectedMemberId.value;
  if (memberId && messagePane.value?.querySelector("[data-chat-message]") && isReading(memberId)) markRead(memberId);
}

function onMessageScroll() {
  if (!nearLatest()) return;
  newMessage.value = false;
  markVisibleConversationRead();
}

function scrollToLatest() {
  const pane = messagePane.value;
  if (pane) pane.scrollTop = pane.scrollHeight;
  onMessageScroll();
}

watch([() => props.open, scopeVersion], async ([open, scope]) => {
  latestNotice.value = "";
  if (!open) {
    emojiOpen.value = false;
    return;
  }
  await nextTick();
  if (!props.open || scope !== scopeVersion.value) return;
  closeButton.value?.focus();
  scrollToLatest();
}, { immediate: true });

watch([selectedMemberId, () => lastMessage.value?.id], async ([member, last], [previousMember, previousLast]) => {
  if (!props.open) return;
  const scope = scopeVersion.value;
  const changedMember = member !== previousMember;
  if (changedMember) {
    sendError.value = "";
    emojiOpen.value = false;
  }
  latestNotice.value = "";
  const follow = changedMember || Boolean(last && !previousLast) || nearLatest() || lastMessage.value?.mine;
  await nextTick();
  if (!props.open || scope !== scopeVersion.value || selectedMember.value?.id !== member || lastMessage.value?.id !== last) return;
  if (follow) scrollToLatest();
  else if (last && last !== previousLast) newMessage.value = true;
  if (!changedMember && previousLast && last !== previousLast && lastMessage.value && !lastMessage.value.mine) {
    latestNotice.value = `${selectedMember.value?.name} yeni bir mesaj gönderdi.`;
  }
});

async function openConversation(id: string) {
  if (!props.open || selectedMember.value) return;
  const scope = scopeVersion.value;
  selectMember(id);
  await nextTick();
  if (props.open && scope === scopeVersion.value && selectedMemberId.value === id) backButton.value?.focus();
}

async function openMembers() {
  const id = selectedMember.value?.id;
  if (!props.open || !id) return;
  const scope = scopeVersion.value;
  backToMembers();
  await nextTick();
  if (!props.open || scope !== scopeVersion.value || selectedMember.value) return;
  const row = [...(memberList.value?.querySelectorAll<HTMLButtonElement>("[data-team-member]") ?? [])]
    .find((button) => button.dataset.teamMember === id);
  (row ?? closeButton.value)?.focus();
}

async function showOlder() {
  const pane = messagePane.value;
  const firstMessage = pane?.querySelector<HTMLElement>("[data-chat-message]");
  if (!pane || !firstMessage || loadingOlder.value) return;
  const offset = firstMessage.offsetTop;
  const focusWasOnHistory = document.activeElement === historyButton.value;
  await loadOlder();
  await nextTick();
  if (pane !== messagePane.value || !firstMessage.isConnected) return;
  pane.scrollTop += firstMessage.offsetTop - offset;
  if (focusWasOnHistory && document.activeElement === document.body) {
    (historyButton.value ?? pane).focus({ preventScroll: true });
  }
}

function onComposerKeydown(event: KeyboardEvent) {
  const target = event.currentTarget;
  if (event.key !== "Enter" || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey
    || event.isComposing || event.keyCode === 229 || (target && composingInputs.has(target))) return;
  event.preventDefault();
  if (!event.repeat) void submit();
}

function setComposerComposition(event: CompositionEvent) {
  const target = event.currentTarget;
  if (!target) return;
  if (event.type === "compositionstart") composingInputs.add(target);
  else composingInputs.delete(target);
}

async function submit() {
  const member = selectedMember.value;
  const original = draft.value;
  const body = original.trim();
  if (!member || !canSend.value) return;
  const files = outgoingFiles.value;
  const scope = scopeVersion.value;
  sendError.value = "";
  try {
    const sent = await sendMessage(body, files);
    if (scope !== scopeVersion.value) return;
    if (!sent) {
      if (selectedMember.value?.id === member.id) sendError.value = "Mesajın gönderildiği doğrulanamadı. Tekrar deneyin.";
      return;
    }
    if (drafts.get(member.id) === original) drafts.delete(member.id);
    if (stagedFiles.get(member.id) === files) stagedFiles.delete(member.id);
    await nextTick();
    if (props.open && scope === scopeVersion.value && selectedMember.value?.id === member.id) scrollToLatest();
  } catch {
    if (scope === scopeVersion.value && selectedMember.value?.id === member.id) sendError.value = "Mesajın gönderildiği doğrulanamadı. Tekrar deneyin.";
  }
}

async function sendProductToConversation(target: ChatProductRecipient, product: ChatProduct): Promise<boolean | null> {
  const current = productShareTarget.value;
  if (!current?.canSend || current.id !== target.id || current.workspace !== target.workspace ||
      current.scopeVersion !== target.scopeVersion) return null;
  const sent = await shareProduct(target.id, product);
  return target.workspace === teamWorkspace.value && target.scopeVersion === scopeVersion.value && !teamAccessIssue.value
    ? sent : null;
}

defineExpose({ productShareTarget, sendProductToConversation });
</script>

<template>
  <Transition name="surface-slide" @before-leave="deactivateLeavingSurface" @after-leave="finishLeavingSurface">
    <aside
      v-if="open"
      :key="scopeVersion"
      id="team-chat-panel"
      class="team-chat"
      :data-chat-scope="scopeVersion"
      aria-labelledby="team-chat-title"
      @keydown.stop
      @keydown.esc.prevent.stop="onPanelEscape"
    >
      <header class="panel-header">
        <bl-button v-if="selectedMember" ref="backButton" variant="tertiary" kind="neutral" icon="arrow_left" label="Ekip üyelerine dön" title="Ekip üyelerine dön" @bl-click="openMembers"></bl-button>
        <TeamAvatar v-if="selectedMember" class="avatar" :name="selectedMember.name" :source="teamAvatarSources.get(selectedMember.id)" />
        <span v-else class="icon-badge" aria-hidden="true"><Icon name="users" :size="17" /></span>
        <div class="header-copy">
          <h2 id="team-chat-title" :title="selectedMember?.name">{{ selectedMember?.name ?? "Ekip" }}</h2>
          <span
            v-if="selectedMember"
            class="member-status"
            :class="{ 'presence-pending': selectedMember.presence === 'unknown' }"
          >
            <span class="presence-dot" :data-presence="selectedMember.presence" :data-status="onlineStatus(selectedMember)" aria-hidden="true"></span>
            <span v-if="onlineStatus(selectedMember)" class="screen-reader-only">Çevrimiçi, </span>
            {{ memberStatusLabel(selectedMember) }}
          </span>
          <span v-else-if="members.length" class="member-status">{{ members.length }} ekip üyesi</span>
        </div>
        <div class="panel-actions">
          <bl-button :variant="pinned ? 'secondary' : 'tertiary'" kind="neutral" icon="pushpin" label="Ekip panelini sabitle" :aria-pressed="Boolean(pinned)" :title="pinLabel" @bl-click="emit('update:pinned', !pinned)"></bl-button>
          <bl-button ref="closeButton" variant="tertiary" kind="neutral" icon="close" label="Ekip panelini kapat" title="Ekip panelini kapat" @bl-click="close"></bl-button>
        </div>
      </header>

      <div v-if="showConnection" class="connection-note">
        <Icon name="alert" :size="15" aria-hidden="true" />
        <span role="status">
          {{ availability === "offline" ? "Çevrimdışısınız. Bu cihaza alınmış mesajları okuyabilirsiniz. Göndermek için bağlantı gerekli." : "Ekip bağlantısı şu anda kullanılamıyor." }}
        </span>
        <bl-button v-if="availability === 'unavailable'" variant="tertiary" size="small" @bl-click="retry()">Yenile</bl-button>
      </div>
      <div v-if="visibleError" class="error-note" role="alert">
        <Icon name="alert" :size="15" aria-hidden="true" />
        <span>{{ visibleError }}</span>
        <bl-button v-if="availability !== 'offline' && !sendError" variant="tertiary" size="small" @bl-click="retry()">Tekrar dene</bl-button>
      </div>

      <div class="chat-body">
        <Transition name="surface-slide" @before-leave="deactivateLeavingSurface" @after-leave="finishLeavingSurface">
          <nav
            v-if="!selectedMember"
            key="member-list"
            ref="memberList"
            class="chat-view member-list om-scroll"
            :data-chat-scope="scopeVersion"
            aria-label="Ekip üyeleri"
            :aria-busy="availability === 'connecting'"
          >
            <ul v-if="members.length">
              <li v-for="member in members" :key="member.id">
                <div v-if="member.self" class="member-row">
                  <TeamAvatar :name="member.name" :source="teamAvatarSources.get(member.id)" />
                  <div class="member-copy">
                    <span class="member-name" :title="member.name">{{ member.name }} <span class="self-tag">Sen</span></span>
                    <span class="member-status">
                      <span class="presence-dot" :data-presence="member.presence" :data-status="onlineStatus(member)" aria-hidden="true"></span>
                      <span v-if="onlineStatus(member)" class="screen-reader-only">Çevrimiçi, </span>
                      {{ memberStatusLabel(member) }}
                    </span>
                    <span v-if="showLastSeen(member)" class="member-last-seen">
                      <template v-if="member.lastSeenAt">Son görülme · <time :datetime="member.lastSeenAt">{{ lastSeenText(member.lastSeenAt) }}</time></template>
                      <template v-else>Son görülme kaydı yok</template>
                    </span>
                  </div>
                  <div v-if="memberStatusAvailable" class="status-control">
                    <bl-select
                      id="team-chat-status"
                      class="status-select"
                      size="small"
                      title="Ekip durumum"
                      :aria-describedby="memberStatusError ? 'team-chat-status-error' : undefined"
                      :aria-busy="Boolean(requestedStatus || memberStatusSaving)"
                      :disabled="Boolean(requestedStatus || memberStatusSaving) || availability !== 'online'"
                      :value="requestedStatus ?? member.status"
                      @bl-select="changeStatus($event.detail?.value)"
                    >
                      <bl-select-option v-for="[value, label] in statusChoices" :key="value" :value="value">{{ label }}</bl-select-option>
                    </bl-select>
                  </div>
                </div>
                <button v-else class="member-row member-action" type="button" :data-team-member="member.id" @click="openConversation(member.id)">
                  <TeamAvatar :name="member.name" :source="teamAvatarSources.get(member.id)" />
                  <span class="member-copy">
                    <span class="member-name" :title="member.name">{{ member.name }}</span>
                    <span class="member-status">
                      <span class="presence-dot" :data-presence="member.presence" :data-status="onlineStatus(member)" aria-hidden="true"></span>
                      <span v-if="onlineStatus(member)" class="screen-reader-only">Çevrimiçi, </span>
                      {{ memberStatusLabel(member) }}
                    </span>
                    <span v-if="showLastSeen(member)" class="member-last-seen">
                      <template v-if="member.lastSeenAt">Son görülme · <time :datetime="member.lastSeenAt">{{ lastSeenText(member.lastSeenAt) }}</time></template>
                      <template v-else>Son görülme kaydı yok</template>
                    </span>
                  </span>
                  <template v-if="unreadBadge(member.id)">
                    <span class="member-unread" aria-hidden="true">{{ unreadBadge(member.id) === 100 ? "99+" : unreadBadge(member.id) }}</span>
                    <span class="screen-reader-only">{{ unreadByMember.get(member.id) }} okunmamış mesaj</span>
                  </template>
                  <Icon v-else name="message" :size="17" class="member-message" aria-hidden="true" />
                </button>
                <p v-if="member.self && memberStatusAvailable && memberStatusError" id="team-chat-status-error" class="status-error" role="alert">
                  {{ memberStatusError }}
                </p>
              </li>
            </ul>
            <div v-else-if="availability === 'online' && !error" class="empty-state">
              <span class="icon-badge"><Icon name="users" :size="19" /></span>
              <strong>Henüz ekip üyesi yok</strong>
            </div>
          </nav>

          <div v-else :key="selectedMember.id" class="chat-view conversation" :data-chat-scope="scopeVersion">
            <p class="screen-reader-only" role="status">{{ latestNotice }}</p>
            <section
              ref="messagePane"
              class="message-pane om-scroll"
              :data-chat-member="selectedMember.id"
              aria-label="Konuşma geçmişi"
              :aria-busy="loadingMessages"
              tabindex="0"
              @scroll="onMessageScroll"
            >
              <div v-if="loadingMessages || syncingMessages" class="history-row" role="status">
                <Icon name="loader" :size="15" class="spin" aria-hidden="true" />
                {{ messages.length ? "Mesajlar güncelleniyor…" : "Konuşma geçmişi yükleniyor…" }}
              </div>
              <div v-if="availability === 'online' && (hasOlder || loadingOlder)" class="history-row">
                <bl-button ref="historyButton" variant="secondary" kind="neutral" icon="clock" :disabled="loadingOlder" @bl-click="showOlder" :loading="loadingOlder">{{ loadingOlder ? "Yükleniyor…" : "Önceki mesajları yükle" }}</bl-button>
              </div>
              <div v-if="!loadingMessages && !messages.length && !visibleError && availability === 'online'" class="empty-state">
                <span class="icon-badge"><Icon name="message" :size="19" /></span>
                <strong>Konuşmayı başlat</strong>
              </div>
              <ol v-if="messages.length" class="message-list" aria-label="Mesajlar">
                <li v-for="message in messageRows" :key="message.id">
                  <div v-if="message.dayHeading" class="day-divider">{{ message.dayHeading }}</div>
                  <div class="message" :class="{ mine: message.mine }" data-chat-message>
                    <div class="bubble" :class="{ 'bubble-with-files': message.attachments.length }">
                      <span class="screen-reader-only">{{ message.mine ? "Sen" : selectedMember.name }}</span>
                      <TeamChatMessageContent
                        v-if="message.body"
                        :body="message.body"
                        :workspace="message.workspace"
                        @play-video="emit('play-video', $event)"
                      />
                      <div v-if="message.attachments.length" class="message-files">
                        <TeamChatAttachment
                          v-for="file in message.attachments"
                          :key="file.id"
                          :file="file"
                          :message-id="message.id"
                          :workspace="message.workspace"
                          :sender="message.sender"
                        />
                      </div>
                      <span class="message-meta">
                        <time v-if="message.time" :datetime="message.createdAt">{{ message.time }}</time>
                        <span v-if="message.receipt" class="receipt" :class="message.receipt.state" role="img"
                          :aria-label="message.receipt.label" v-tip="message.receipt.tip">
                          <svg viewBox="0 0 18 11" width="18" height="11" aria-hidden="true" fill="none" stroke="currentColor"
                            stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path :d="message.receipt.state === 'sent' ? 'M3.5 5.8 6.4 8.7 12.5 2.3' : 'M1.5 5.8 4.4 8.7 10.5 2.3'" />
                            <path v-if="message.receipt.state !== 'sent'" d="M7.6 8.2 8.1 8.7 14.2 2.3" />
                          </svg>
                        </span>
                      </span>
                    </div>
                  </div>
                </li>
              </ol>
            </section>

            <div v-if="newMessage" class="jump-row">
              <bl-button variant="secondary" kind="neutral" @bl-click="scrollToLatest">Yeni mesajlara git</bl-button>
            </div>

            <form class="composer" @submit.prevent="submit">
              <div class="composer-label">
                <label :for="composerId">Mesaj</label>
                <span :id="`${composerId}-shortcut`" class="message-shortcut">Enter ile gönder · Shift+Enter ile satır ekle</span>
              </div>
              <bl-textarea
                :id="composerId"
                ref="composerInput"
                :value="draft"
                class="message-input"
                rows="3"
                @bl-input="draft = $event.detail"
                :maxlength="maxLength * 2"
                placeholder="Mesajını yaz…"
                :aria-describedby="`${composerId}-shortcut ${composerId}-length`"
                @keydown="onComposerKeydown"
                @compositionstart="setComposerComposition"
                @compositionend="setComposerComposition"
              />
              <ul v-if="outgoingFiles.length" class="pending-files" aria-label="Gönderilecek dosyalar">
                <li v-for="file in outgoingFiles" :key="file.id">
                  <Icon :name="file.mime === 'application/pdf' ? 'fileText' : 'image'" :size="14" aria-hidden="true" />
                  <span :title="file.name">{{ file.name }}</span>
                  <bl-button variant="tertiary" kind="neutral" icon="close" :label="`${file.name} ekini kaldır`" :disabled="sending || preparingFiles" @bl-click="removeAttachment(file.id)"></bl-button>
                </li>
              </ul>
              <div class="composer-footer">
                <div class="composer-tools">
                  <input ref="fileInput" type="file" :accept="chatAttachmentAccept" multiple hidden @change="addAttachments" />
                  <bl-button variant="tertiary" kind="neutral" icon="attach" label="PDF veya görsel ekle" v-tip="'PDF veya görsel ekle'" :disabled="sending || preparingFiles || outgoingFiles.length >= maxChatAttachments" @bl-click="fileInput?.click()" :loading="preparingFiles"></bl-button>
                  <div ref="emojiTool" class="emoji-tool">
                    <bl-button ref="emojiButton" variant="tertiary" kind="neutral" icon="happy" label="Emoji ekle" v-tip="emojiOpen ? undefined : 'Emoji ekle'" :aria-expanded="emojiOpen" @bl-click="toggleEmoji"></bl-button>
                    <TeamChatEmojiPicker v-if="emojiOpen" @choose="insertEmoji" />
                  </div>
                </div>
                <span :id="`${composerId}-length`" class="message-length" :class="{ 'over-limit': draftLength > maxLength }">{{ draftLength }} / {{ maxLength }}</span>
                <bl-button icon="send" type="submit" :disabled="!canSend" :loading="sending">{{ sending ? "Gönderiliyor…" : "Gönder" }}</bl-button>
              </div>
            </form>
          </div>
        </Transition>
      </div>
    </aside>
  </Transition>
</template>

<style scoped>
.team-chat {
  position: absolute;
  inset: 0 0 0 auto;
  width: min(100%, var(--team-chat-width, 380px));
  z-index: 45;
  display: flex;
  flex-direction: column;
  background: var(--c-bg);
  color: var(--c-text);
  border-left: 1px solid var(--c-border);
}
.panel-header {
  flex: none;
  min-height: 64px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 12px;
  border-bottom: 1px solid var(--c-border);
}
.header-copy, .member-copy { min-width: 0; flex: 1; }
.panel-actions { flex: none; display: flex; align-items: center; gap: 4px; }
.header-copy h2 {
  margin: 0;
  color: var(--c-text);
  font-size: var(--bl-font-size-l);
  font-weight: var(--bl-font-weight-semibold);
  letter-spacing: -0.018em;
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
}
.member-action:hover { background: var(--c-hover); color: var(--c-text); }
.team-chat button:focus-visible, .message-pane:focus-visible, .status-select:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.connection-note, .error-note {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--c-border);
  background: var(--c-list);
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
  line-height: 1.4;
}
.connection-note { color: var(--warn-text); border-color: var(--warn-border); background: var(--warn-bg); }
.error-note { color: var(--badge-eksik-c); background: var(--badge-eksik-bg); }
.connection-note > :is(svg, bl-icon), .error-note > :is(svg, bl-icon) { flex: none; }
.connection-note span, .error-note span { min-width: 0; overflow-wrap: anywhere; }
.chat-body { position: relative; flex: 1; min-height: 0; overflow: clip; }
.chat-view { position: absolute; inset: 0; z-index: 1; background: var(--c-bg); }
.chat-view.surface-slide-leave-active { z-index: 0; }
.member-list {
  --slide-enter-offset: calc(-1 * var(--slide-distance, 20px));
  --slide-leave-offset: var(--slide-enter-offset);
  overflow: auto;
  padding: 12px;
}
.member-list ul, .message-list { margin: 0; padding: 0; list-style: none; }
.member-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 58px;
  margin: 0 0 2px;
  padding: 8px 8px;
  border: 1px solid transparent;
  border-radius: var(--bl-border-radius-l);
  background: transparent;
  color: var(--c-text);
  text-align: left;
}
.member-action { cursor: pointer; }
.member-action:hover { border-color: var(--c-border-soft); }
.member-name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--bl-font-size-m);
  font-weight: var(--bl-font-weight-semibold);
}
.member-status {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
  line-height: 1.25;
}
.presence-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--c-faint); }
.presence-dot[data-presence="online"] { background: var(--green); box-shadow: 0 0 0 2px var(--ok-soft-bg); }
.presence-dot[data-status="busy"] { background: var(--amber); box-shadow: 0 0 0 2px var(--warn-bg); }
.presence-dot[data-status="in_meeting"] { background: var(--badge-eksik-c); box-shadow: 0 0 0 2px var(--badge-eksik-bg); }
.presence-dot[data-status="on_break"] { background: var(--badge-bekliyor-c); box-shadow: 0 0 0 2px var(--badge-bekliyor-bg); }
.presence-dot[data-presence="unknown"] { border: 1px solid var(--c-soft); background: transparent; }
.member-last-seen {
  display: block;
  margin-top: 4px;
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
  line-height: 1.35;
}
.member-last-seen time { white-space: nowrap; font-variant-numeric: tabular-nums; }
.status-control { position: relative; flex: none; }
.status-control::after {
  position: absolute;
  top: calc(50% - 5px);
  right: 11px;
  width: 6px;
  height: 6px;
  border: solid var(--c-mid);
  border-width: 0 1.5px 1.5px 0;
  transform: rotate(45deg);
  pointer-events: none;
  content: "";
}
.status-select { width: 150px; }
.status-error { margin: 0 8px 8px; padding-left: 48px; color: var(--badge-eksik-c); font-size: var(--bl-font-size-s); line-height: 1.35; }
.self-tag {
  margin-left: 4px;
  padding: 2px 4px;
  border-radius: var(--bl-border-radius-m);
  background: var(--c-chip);
  color: var(--c-mid);
  font-size: var(--bl-font-size-xs);
  font-weight: var(--bl-font-weight-medium);
}
.member-message { flex: none; color: var(--c-soft); }
.member-action:hover .member-message { color: var(--accent); }
.presence-pending { visibility: hidden; }
.member-unread {
  flex: none;
  min-width: 21px;
  padding: 2px 4px;
  border-radius: var(--bl-border-radius-pill);
  background: var(--accent-tint);
  color: var(--badge-bekliyor-c);
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-semibold);
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.conversation { display: flex; flex-direction: column; }
.message-pane {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-anchor: none;
  padding: 12px 16px 16px;
  background: var(--c-list);
}
.message-pane:focus-visible { outline-offset: -2px; }
.empty-state {
  min-height: 150px;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  padding: 20px 12px;
  text-align: center;
  font-size: var(--bl-font-size-m);
}
.empty-state .icon-badge { margin-bottom: 4px; }
.empty-state strong { font-weight: var(--bl-font-weight-semibold); }
.history-row { display: flex; justify-content: center; margin-bottom: 12px; }
.message-list { display: grid; gap: 8px; }
.day-divider {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 0 8px;
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
  white-space: nowrap;
}
.day-divider::before, .day-divider::after { content: ""; flex: 1; height: 1px; background: var(--c-border); }
.message { display: flex; }
.message.mine { justify-content: flex-end; }
.bubble {
  max-width: 88%;
  min-width: 0;
  padding: 8px 12px 8px;
  border: 1px solid var(--c-border);
  border-radius: 11px 11px 11px 4px;
  background: var(--c-card);
  font-size: var(--bl-font-size-m);
  line-height: 1.45;
}
.mine .bubble { border-radius: 11px 11px 4px 11px; background: var(--accent-tint); }
.bubble-with-files { width: min(88%, 268px); }
.message-files { display: grid; gap: 8px; }
.message-files:not(:first-child) { margin-top: 4px; }
.message-meta { display: flex; align-items: center; justify-content: flex-end; gap: var(--bl-size-3xs); margin-top: 4px; color: var(--c-mid); }
.bubble time { font-size: var(--bl-font-size-xs); font-variant-numeric: tabular-nums; }
.receipt { display: inline-flex; color: var(--c-mid); }
.receipt.read { color: var(--bl-color-info); }
.jump-row { display: flex; justify-content: center; padding: 4px 8px; border-top: 1px solid var(--c-border); background: var(--c-list); }
.composer { flex: none; display: grid; gap: 8px; padding: 12px 16px 16px; border-top: 1px solid var(--c-border); }
.composer-label { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 4px 8px; }
.composer label { font-size: var(--bl-font-size-s); font-weight: var(--bl-font-weight-semibold); }
.message-shortcut { color: var(--c-mid); font-size: var(--bl-font-size-xs); line-height: 1.35; }
.message-input { width: 100%; }
.composer-footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.composer-tools { display: flex; align-items: center; gap: 2px; }
.emoji-tool { position: relative; }
.message-length { margin-left: auto; color: var(--c-mid); font-size: var(--bl-font-size-s); font-variant-numeric: tabular-nums; white-space: nowrap; }
.message-length.over-limit { color: var(--badge-eksik-c); }
.pending-files { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.pending-files li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 2px 4px 2px 8px;
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-card);
  color: var(--c-mid);
  font-size: var(--bl-font-size-s);
}
.pending-files li span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.screen-reader-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (prefers-reduced-motion: reduce) {
  .team-chat .spin { animation: none; }
}
@media (max-width: 380px) {
  .panel-header { gap: 8px; padding-inline: 8px; }
  .panel-header .avatar { --team-avatar-size: 30px; }
  .panel-header .icon-action { width: 28px; }
}
</style>
