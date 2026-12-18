<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { connectTeam, disconnectTeam, teamAccessIssue, teamConnectionRetry, teamSessionNotice, teamSigningOut, teamUser, teamWorkspaceError, teamWorkspaceLoading } from "../teamConnection";
import Icon from "./Icon.vue";
import ModalShell from "./ModalShell.vue";

const props = defineProps<{ checking: boolean }>();
const emailInput = ref<HTMLElement | null>(null);
const signingIn = ref(false);
const error = ref("");
const canSignIn = computed(() => !props.checking && !teamUser.value);

watch(canSignIn, async (enabled) => {
  if (enabled) {
    await nextTick();
    emailInput.value?.focus();
  }
}, { immediate: true });

async function login(event: SubmitEvent) {
  if (signingIn.value || teamSigningOut.value) return;
  const form = event.currentTarget as HTMLFormElement;
  const fields = new FormData(form);
  const email = String(fields.get("email") ?? "").trim();
  const password = String(fields.get("password") ?? "");
  if (!email || !password) {
    error.value = "E-posta adresinizi ve parolanızı girin.";
    return;
  }
  error.value = "";
  signingIn.value = true;
  try {
    await connectTeam(email, password);
    // bl-input, form.reset() ile temizlenmiyor; parola alanda kalmasın diye elle boşaltılır.
    form.querySelectorAll<HTMLInputElement>("bl-input").forEach((field) => { field.value = ""; });
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "Oturum açılamadı. Tekrar deneyin.";
  } finally {
    signingIn.value = false;
  }
}
</script>

<template>
  <main class="welcome">
    <ModalShell
      :open="true"
      :closable="false"
      :width="460"
      icon="search"
      :label="teamUser && !checking ? 'Ekip çalışma alanı' : 'Inside Manager’a hoş geldiniz'"
      :title="teamUser && !checking ? 'Ekip çalışma alanı' : 'Inside Manager’a hoş geldiniz'"
      :sub="canSignIn ? 'Ekip hesabınızla oturum açın.' : undefined"
    >
      <p v-if="checking || teamWorkspaceLoading" class="welcome-status" role="status">
        <Icon name="refresh" class="welcome-spinner" :size="15" />
        {{ checking ? "Kayıtlı oturum kontrol ediliyor…" : "Çalışma alanı açılıyor…" }}
      </p>

      <form v-else-if="canSignIn" class="welcome-form" @submit.prevent="login">
        <bl-input ref="emailInput" name="email" type="email" label="E-posta" label-fixed
          autocomplete="username" required />
        <bl-input name="password" type="password" label="Parola" label-fixed
          autocomplete="current-password" required />
        <p v-if="error || teamSessionNotice" class="welcome-error" role="alert">{{ error || teamSessionNotice }}</p>
        <bl-button class="welcome-submit" type="submit" size="large" :loading="signingIn"
          loading-label="Oturum açılıyor…" :disabled="teamSigningOut">Oturum aç</bl-button>
      </form>

      <template v-else>
        <p class="welcome-status" role="status">
          {{ teamAccessIssue ? "Bu çalışma alanına erişim doğrulanamadı." :
            teamWorkspaceError || "Çalışma alanı yükleniyor…" }}
        </p>
        <p v-if="teamSessionNotice" class="welcome-error" role="alert">{{ teamSessionNotice }}</p>
        <div class="welcome-actions">
          <bl-button :disabled="teamSigningOut" @bl-click="teamConnectionRetry++">Tekrar dene</bl-button>
          <bl-button variant="secondary" kind="neutral" :disabled="teamSigningOut" @bl-click="disconnectTeam()">Oturumu kapat</bl-button>
        </div>
      </template>
    </ModalShell>
  </main>
</template>

<style scoped>
.welcome {
  min-height: 100dvh;
  background: var(--c-bg);
}
.welcome-form {
  display: grid;
  gap: 16px;
}
.welcome-form bl-input { width: 100%; }
.welcome-submit {
  --bl-button-display: block;
  margin-top: 4px;
}
.welcome-status, .welcome-error {
  margin: 0;
  font-size: var(--bl-font-size-m);
  line-height: 1.5;
}
.welcome-status {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--c-mid);
}
.welcome-error { color: var(--red); }
.welcome-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.welcome-spinner {
  flex: none;
  animation: spin .8s linear infinite;
}
@media (prefers-reduced-motion: reduce) {
  .welcome-spinner { animation: none; }
}
</style>
