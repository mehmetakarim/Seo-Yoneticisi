<script setup lang="ts">
import { computed } from "vue";
import ModalShell from "../ModalShell.vue";

/**
 * Teklifi düzenlemeye alma ve silme onayı.
 *
 * Arka planı kapatma, Esc ve dışarı tıklama Baklava iletişim kutusundan gelir. Önceki sürüm
 * uygulama kökünü ayrıca `inert` yapıyordu; pencere herhangi bir nedenle kapanamazsa uygulama
 * kilitli kalıyordu. Bu yüzden o ayar kaldırıldı.
 */
const props = defineProps<{ action: "revise" | "trash"; number: string; busy: boolean }>();
const emit = defineEmits<{ close: []; confirm: [] }>();
const title = computed(() => props.action === "revise" ? "Teklifi düzenle" : "Teklifi sil");
</script>

<template>
  <!-- Teklif düzenleyici kapsayıcı sorgusu kullandığı için pencere gövdeye taşınır;
       aksi hâlde sabit konumlu arka plan düzenleyicinin içinde kalırdı. -->
  <Teleport to="body">
  <ModalShell open :label="title" :title="title" :sub="number" :closable="!busy" @close="emit('close')">
    <p v-if="action === 'revise'" class="lifecycle-copy">
      Teklif taslağa alınır ve gönderilmiş sürümler korunur. Düzenledikten sonra gönderildi olarak işaretlediğinizde geçmişe yeni bir sürüm eklenir.
    </p>
    <p v-else class="lifecycle-copy">
      Teklif aktif listeden kaldırılır. Kalemleri ve gönderim geçmişiyle birlikte <strong>Silinenler</strong> bölümünden geri yükleyebilirsiniz.
    </p>
    <template #footer>
      <bl-button variant="secondary" kind="neutral" :disabled="busy" @bl-click="emit('close')">Vazgeç</bl-button>
      <bl-button :kind="action === 'trash' ? 'danger' : 'default'" :loading="busy" @bl-click="emit('confirm')">
        {{ busy ? "İşleniyor…" : action === "revise" ? "Taslağa al ve düzenle" : "Teklifi sil" }}
      </bl-button>
    </template>
  </ModalShell>
  </Teleport>
</template>

<style scoped>
.lifecycle-copy { margin: 0; line-height: 1.6; }
</style>
