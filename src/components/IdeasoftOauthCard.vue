<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { openUrl } from "@tauri-apps/plugin-opener";
import { teamReachable, teamSession, teamUser, teamWorkspace } from "../teamConnection";
import { beginIdeasoftOauth, ideasoftOauthStatus, pendingErrorMessages, type IdeasoftOauthStatus } from "../teamIdeasoftOauth";

/** Oturumdaki kullanıcının rolü; bağlantıyı yalnızca yönetici kurabilir. */
const props = defineProps<{ role: "owner" | "editor" | "viewer" | null }>();
const emit = defineEmits<{ connected: [] }>();

const status = ref<IdeasoftOauthStatus | null>(null);
const loading = ref(false);
const error = ref("");
const notice = ref("");
const clientId = ref("");
const clientSecret = ref("");
const starting = ref(false);
const waiting = ref(false);
const copied = ref(false);
const formOpen = ref(false);
let poll: ReturnType<typeof setInterval> | undefined;
let pollUntil = 0;

const isOwner = computed(() => props.role === "owner");
const online = computed(() => teamReachable.value !== false && !!teamSession.value);
const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });
const formatted = (value?: string | null) => {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.valueOf()) ? dateFormat.format(date) : "";
};
const state = computed(() => !status.value ? "unknown" : status.value.needs_reauth ? "reauth" : status.value.connected ? "connected" : "none");

function stopPolling() {
  if (poll) clearInterval(poll);
  poll = undefined;
  waiting.value = false;
}

async function load(silent = false) {
  if (!teamWorkspace.value || !online.value || props.role === "viewer" || props.role === null) return;
  if (!silent) loading.value = true;
  try {
    const previous = status.value;
    status.value = await ideasoftOauthStatus();
    if (!silent) error.value = "";
    if (waiting.value) {
      const reconnected = status.value.connected && !status.value.needs_reauth && !status.value.pending
        && (!previous?.connected || status.value.connected_at !== connectedBefore);
      if (reconnected) {
        stopPolling();
        notice.value = "IdeaSoft bağlantısı kuruldu. Token artık kendiliğinden yenilenecek.";
        clientId.value = clientSecret.value = "";
        formOpen.value = false;
        emit("connected");
      } else if (!status.value.pending && status.value.pending_error) {
        stopPolling();
        error.value = pendingErrorMessages[status.value.pending_error] ?? "IdeaSoft yetkilendirmesi tamamlanmadı. Yeniden deneyin.";
      } else if (Date.now() > pollUntil) {
        stopPolling();
        error.value = "Yetkilendirme süresi doldu. Yeniden deneyin.";
      }
    }
  } catch (problem) {
    if (!silent) error.value = problem instanceof Error ? problem.message : "Bağlantı durumu alınamadı.";
  } finally {
    loading.value = false;
  }
}
let connectedBefore: string | null | undefined;

watch([teamWorkspace, teamUser, online, () => props.role], () => {
  stopPolling();
  status.value = null;
  error.value = notice.value = "";
  void load();
}, { immediate: true });
onBeforeUnmount(stopPolling);

async function copyRedirect() {
  if (!status.value) return;
  await navigator.clipboard.writeText(status.value.redirect_uri);
  copied.value = true;
  setTimeout(() => (copied.value = false), 1600);
}

async function start() {
  if (starting.value || waiting.value) return;
  starting.value = true;
  error.value = notice.value = "";
  try {
    connectedBefore = status.value?.connected_at;
    const url = await beginIdeasoftOauth(clientId.value, clientSecret.value);
    // Gizli anahtar sunucuya ulaştı; ekranda tutmaya gerek yok.
    clientSecret.value = "";
    await openUrl(url);
    waiting.value = true;
    pollUntil = Date.now() + 5 * 60_000;
    poll = setInterval(() => void load(true), 2_500);
  } catch (problem) {
    error.value = problem instanceof Error ? problem.message : "Yetkilendirme başlatılamadı.";
  } finally {
    starting.value = false;
  }
}
</script>

<template>
  <section v-if="role === 'owner' || role === 'editor'" class="oauth">
    <header class="oauth-head">
      <div>
        <strong>Otomatik token yenileme</strong>
        <p class="oauth-hint">IdeaSoft’a bir kez yetki verin; ortak bağlantının token’ı her gün elle girilmeden yenilensin.</p>
      </div>
      <bl-badge v-if="state === 'connected'" class="tone-tamamlandi" icon="check">Açık</bl-badge>
      <bl-badge v-else-if="state === 'reauth'" class="tone-eksik" icon="warning">Yeniden yetki gerekli</bl-badge>
      <bl-badge v-else-if="state === 'none'" class="tone-bekliyor">Kapalı</bl-badge>
    </header>

    <p v-if="loading && !status" class="oauth-hint"><bl-spinner size="var(--bl-size-m)" /> Bağlantı durumu alınıyor…</p>
    <bl-alert v-if="error" variant="danger" icon role="alert">{{ error }}</bl-alert>
    <bl-alert v-if="notice" variant="success" icon role="status">{{ notice }}</bl-alert>

    <template v-if="status">
      <p v-if="state === 'connected'" class="oauth-line">
        {{ status.origin?.replace(/^https:\/\//, "") }} · {{ formatted(status.connected_at) }} tarihinde bağlandı.
        Geçerli token {{ formatted(status.access_expires_at) }} sonrasında kendiliğinden yenilenir.
      </p>
      <bl-alert v-if="state === 'reauth'" variant="warning" icon>
        IdeaSoft yenileme iznini reddetti (API kaydı silinmiş, izinleri değişmiş ya da 2 aydır kullanılmamış olabilir).
        {{ isOwner ? "Aşağıdan yeniden yetki verin." : "Yöneticinin yeniden yetki vermesi gerekiyor." }}
      </bl-alert>
      <bl-alert v-if="!status.store_configured" variant="warning" icon>
        Sunucuda bu çalışma alanı için mağaza adresi tanımlı değil. Önce Supabase Secrets’ta ortak IdeaSoft ayarını tanımlayın.
      </bl-alert>

      <template v-if="isOwner && status.store_configured">
        <div v-if="state === 'connected' && !formOpen" class="oauth-actions">
          <bl-button variant="secondary" kind="neutral" icon="change" @bl-click="formOpen = true">Yeniden bağlan</bl-button>
        </div>
        <form v-else class="oauth-form" @submit.prevent="start">
          <ol class="oauth-steps">
            <li>
              IdeaSoft panelinde <strong>Entegrasyonlar → API → Ekle</strong> ile bir kayıt açın, gereken okuma ve yazma izinlerini seçin
              ve <strong>Redirect URL</strong> alanına şu adresi aynen yazın:
              <div class="oauth-redirect">
                <code>{{ status.redirect_uri }}</code>
                <bl-button variant="secondary" kind="neutral" size="small" icon="copy" @bl-click="copyRedirect">{{ copied ? "Kopyalandı" : "Kopyala" }}</bl-button>
              </div>
            </li>
            <li>Kaydın Client ID ve Client Secret değerlerini buraya yapıştırın.</li>
            <li>“IdeaSoft’ta yetki ver” ile açılan sayfada izni onaylayın.</li>
          </ol>
          <div class="settings-fields">
            <bl-input label="Client ID" required autocomplete="off" spellcheck="false" :value="clientId" :disabled="starting || waiting"
              @bl-input="clientId = $event.detail" />
            <bl-input label="Client Secret" type="password" required autocomplete="off" spellcheck="false" :value="clientSecret"
              :disabled="starting || waiting" help-text="Sunucudaki şifreli kasada saklanır; bu cihaza kaydedilmez."
              @bl-input="clientSecret = $event.detail" />
          </div>
          <div class="oauth-actions">
            <bl-button type="submit" icon="external_link" :disabled="!online || waiting" :loading="starting" @bl-click="start">IdeaSoft’ta yetki ver</bl-button>
            <bl-button v-if="waiting" variant="secondary" kind="neutral" @bl-click="stopPolling">Beklemeyi bırak</bl-button>
            <bl-button v-else-if="formOpen" variant="secondary" kind="neutral" @bl-click="formOpen = false">Vazgeç</bl-button>
          </div>
          <p v-if="waiting" class="oauth-hint" role="status"><bl-spinner size="var(--bl-size-m)" /> Tarayıcıda izni onaylamanız bekleniyor…</p>
        </form>
      </template>
      <p v-else-if="!isOwner && state === 'none'" class="oauth-hint">Otomatik yenilemeyi yönetici açabilir.</p>
    </template>
  </section>
</template>

<style scoped>
.oauth { display: grid; gap: var(--bl-size-s); padding: var(--bl-size-m); border-top: 1px solid var(--c-border-soft); }
.oauth-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--bl-size-s); }
.oauth-head strong { font-size: var(--bl-font-size-m); font-weight: var(--bl-font-weight-semibold); }
.oauth-head p { margin: var(--bl-size-3xs) 0 0; }
.oauth-line { margin: 0; color: var(--c-text); font-size: var(--bl-font-size-s); line-height: 1.5; }
.oauth-form { display: grid; gap: var(--bl-size-s); }
.oauth-steps { display: grid; gap: var(--bl-size-2xs); margin: 0; padding-left: var(--bl-size-l); color: var(--c-text); font-size: var(--bl-font-size-s); line-height: 1.5; }
.oauth-redirect { display: flex; align-items: center; gap: var(--bl-size-2xs); margin-top: var(--bl-size-3xs); }
.oauth-redirect code { flex: 1; min-width: 0; padding: var(--bl-size-3xs) var(--bl-size-2xs); border: 1px solid var(--c-border); border-radius: var(--bl-border-radius-s); background: var(--c-chip); font-size: var(--bl-font-size-xs); overflow-wrap: anywhere; user-select: all; }
.oauth-actions { display: flex; flex-wrap: wrap; gap: var(--bl-size-2xs); }
.oauth-hint { display: flex; align-items: center; gap: var(--bl-size-2xs); margin: 0; color: var(--c-mid); font-size: var(--bl-font-size-s); line-height: 1.5; }
.oauth-form .settings-fields { display: grid; grid-template-columns: 1fr 1fr; gap: var(--bl-size-s); align-items: start; }
</style>
