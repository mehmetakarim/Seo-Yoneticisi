<script setup lang="ts">
/**
 * İpucu balonu: Baklava `bl-tooltip`. Metin yoksa içerik olduğu gibi çizilir.
 * Eski `data-tip` balonları sahte öğeyle çiziliyor ve kaydırma kaplarını taşırıyordu;
 * yeni yerlerde bu bileşen kullanılır.
 */
defineProps<{ text?: string; placement?: string }>();
</script>

<template>
  <bl-tooltip v-if="text" :placement="placement ?? 'top'">
    <span slot="tooltip-trigger" class="tip-trigger"><slot /></span>
    {{ text }}
  </bl-tooltip>
  <slot v-else />
</template>

<style scoped>
.tip-trigger { display: inline-flex; max-width: 100%; }
</style>
