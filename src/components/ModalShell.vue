<script setup lang="ts">
/**
 * Pencerelerin ortak iskeleti: Baklava `bl-dialog`.
 *
 * Başlık, kapatma düğmesi, kayan gövde ve yapışık eylem şeridi Baklava'dan gelir; çağıranlar
 * yalnızca içeriği ve `footer` yuvasındaki eylemleri verir. Önceden bu iskelet dört yerde
 * ayrı yazılmıştı; şimdi görünümün kendisi de uygulamaya özel değil.
 */
withDefaults(
  defineProps<{
    /** Pencere açık mı. İçerik yalnızca açıkken oluşturulur. */
    open: boolean;
    /** Ekran okuyucu için ad. */
    label: string;
    title: string;
    /** Eski iskeletten kalan ikon adı; Baklava penceresinde başlık ikonu yok, yok sayılır. */
    icon?: string;
    /** Başlığın altındaki tek satır. Zengin metin gerekiyorsa `sub` yuvasını kullanın. */
    sub?: string;
    /** Kapat düğmesi, Esc ve dışarı tıklama. Kapatması sakıncalıysa çağıran `false` verir. */
    closable?: boolean;
    /** Genişlik (px). */
    width?: number;
    /** Eski iskeletten kalan ayar; Baklava gövdesi kendiliğinden kayar. */
    scroll?: boolean;
  }>(),
  { closable: true, width: 480, scroll: false, icon: undefined, sub: undefined },
);

/**
 * ⚠️ Meşguliyet kilidi **bilinçli olarak burada DEĞİL**: çağıran `closable`ı kendi durumundan
 * hesaplar. Açık/kapalı durumu da çağırandadır; bu yüzden Baklava'nın kendi kapanışı
 * durdurulur ve yalnızca `close` yayılır.
 */
const emit = defineEmits<{ close: [] }>();
function requestClose(event: Event) {
  event.preventDefault();
  emit("close");
}
</script>

<template>
  <bl-dialog
    class="modal"
    :open="open"
    :caption="title"
    :critical="!closable"
    :style="{ '--bl-dialog-width': width + 'px' }"
    @bl-dialog-request-close="requestClose"
  >
    <template v-if="open">
      <!-- Çağıranlar odak yönetimi için açık DOM'da `[role="dialog"]` arıyor; Baklava'nın kendi
           iletişim kutusu öğesi gölge DOM'da kaldığından içerik kabı bu rolü taşır. -->
      <div class="m-panel" role="dialog" :aria-label="label">
        <div v-if="sub || $slots.sub" class="m-sub"><slot name="sub">{{ sub }}</slot></div>
        <div class="m-body"><slot /></div>
      </div>
      <div v-if="$slots.footer" slot="primary-action" class="m-foot"><slot name="footer" /></div>
    </template>
  </bl-dialog>
</template>

<style scoped>
.m-panel:focus { outline: none; }
.m-sub {
  margin-bottom: var(--bl-size-m);
  font: var(--bl-font-body-text-2);
  color: var(--bl-color-neutral-dark);
  overflow-wrap: anywhere;
}
.m-sub :deep(b) { color: var(--bl-color-primary); }
.m-body {
  display: flex;
  flex-direction: column;
  gap: var(--bl-size-xs);
  font: var(--bl-font-body-text-2);
  color: var(--bl-color-neutral-darker);
}
.m-foot {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--bl-size-2xs);
}
</style>
