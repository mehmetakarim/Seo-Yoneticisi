<script setup lang="ts">
import { ref } from "vue";
import ModalShell from "../ModalShell.vue";
import type { QuoteOwner } from "../../quoteOwners";

/**
 * Listelenen teklifleri tek seferde bir kişiye yazar (Kanzo #559).
 *
 * Sahip alanından önce oluşmuş teklifler sahipsiz; binlercesi tek tek atanamaz. Hangi
 * tekliflerin atanacağını liste belirler (durum, sahip süzgeci ve arama), pencere yalnızca
 * kime yazılacağını sorar.
 */
defineProps<{ count: number; owners: QuoteOwner[]; busy: boolean; done: number }>();
const emit = defineEmits<{ close: []; confirm: [owner: string | null] }>();
const NONE = "__none";
const target = ref("");
</script>

<template>
  <Teleport to="body">
  <ModalShell open label="Toplu sahip ataması" title="Listelenenleri ata"
    :sub="`${count.toLocaleString('tr-TR')} teklif`" :closable="!busy" @close="emit('close')">
    <p class="bulk-copy">
      Şu an listelenen <strong>{{ count.toLocaleString("tr-TR") }}</strong> teklifin sahibi değişir.
      Durum, sahip süzgeci ve arama neyi gösteriyorsa o atanır; teklifin içeriğine dokunulmaz.
    </p>
    <bl-select label="Yeni sahip" label-fixed placeholder="Kişi seçin" :value="target" :disabled="busy"
      @bl-select="target = $event.detail?.value ?? ''">
      <bl-select-option v-for="owner in owners" :key="owner.id" :value="owner.id">{{ owner.name }}</bl-select-option>
      <bl-select-option :value="NONE">Sahipsiz bırak</bl-select-option>
    </bl-select>
    <p v-if="busy" class="bulk-copy" role="status">
      {{ done.toLocaleString("tr-TR") }} / {{ count.toLocaleString("tr-TR") }} teklif işlendi…
    </p>
    <template #footer>
      <bl-button variant="secondary" kind="neutral" :disabled="busy" @bl-click="emit('close')">Vazgeç</bl-button>
      <bl-button :disabled="!target" :loading="busy" @bl-click="emit('confirm', target === NONE ? null : target)">
        {{ busy ? "Atanıyor…" : "Ata" }}
      </bl-button>
    </template>
  </ModalShell>
  </Teleport>
</template>

<style scoped>
.bulk-copy { margin: 0 0 var(--bl-size-s); line-height: 1.6; }
</style>
