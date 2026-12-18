<script setup lang="ts">
import { ref, watch } from "vue";
import { changeTeamPassword } from "../teamMembers";
import ModalShell from "./ModalShell.vue";

const props = defineProps<{ open: boolean; required?: boolean }>();
const emit = defineEmits<{ close: []; changed: [] }>();

const current = ref("");
const next = ref("");
const repeat = ref("");
const busy = ref(false);
const error = ref("");

watch(() => props.open, (open) => {
  if (!open) return;
  current.value = next.value = repeat.value = error.value = "";
});

async function submit() {
  if (busy.value) return;
  error.value = next.value !== repeat.value ? "Yeni parolalar eşleşmiyor." : "";
  if (error.value) return;
  busy.value = true;
  try {
    await changeTeamPassword(current.value, next.value);
    current.value = next.value = repeat.value = "";
    emit("changed");
  } catch (problem) {
    error.value = problem instanceof Error ? problem.message : "Parola değiştirilemedi.";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <ModalShell :open="open" label="Parolayı değiştir" title="Parolayı değiştir" :closable="!busy" @close="emit('close')">
      <form class="password-form" @submit.prevent="submit">
        <p v-if="required" class="password-copy">Hesabınız yönetici tarafından geçici parolayla açıldı. Devam etmeden önce kendi parolanızı belirleyin.</p>
        <bl-input label="Mevcut parola" type="password" required autocomplete="current-password" :value="current" :disabled="busy" autofocus
          @bl-input="current = $event.detail" />
        <bl-input label="Yeni parola" type="password" required autocomplete="new-password" minlength="10" maxlength="72"
          help-text="En az 10 karakter." :value="next" :disabled="busy" @bl-input="next = $event.detail" />
        <bl-input label="Yeni parola (tekrar)" type="password" required autocomplete="new-password" :value="repeat" :disabled="busy"
          @bl-input="repeat = $event.detail" />
        <bl-alert v-if="error" variant="danger" icon role="alert">{{ error }}</bl-alert>
        <button type="submit" hidden />
      </form>
      <template #footer>
        <bl-button variant="secondary" kind="neutral" :disabled="busy" @bl-click="emit('close')">{{ required ? "Sonra" : "Vazgeç" }}</bl-button>
        <bl-button :loading="busy" @bl-click="submit">Parolayı değiştir</bl-button>
      </template>
    </ModalShell>
  </Teleport>
</template>

<style scoped>
.password-form { display: grid; gap: var(--bl-size-s); }
.password-copy { margin: 0; color: var(--c-text); font-size: var(--bl-font-size-m); line-height: 1.5; }
</style>
