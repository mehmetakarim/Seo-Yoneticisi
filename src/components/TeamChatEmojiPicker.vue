<script setup lang="ts">
const emit = defineEmits<{ choose: [emoji: string] }>();

const emojis = [
  ["😀", "Gülümseme"], ["😂", "Kahkaha"], ["🙂", "Hafif gülümseme"], ["😉", "Göz kırpma"], ["😍", "Hayranlık"], ["🤔", "Düşünüyorum"],
  ["😅", "Rahatladım"], ["😎", "Güneş gözlüğü"], ["😮", "Şaşkınlık"], ["😕", "Kararsızım"], ["😢", "Üzgünüm"], ["🙏", "Teşekkürler"],
  ["👍", "Beğendim"], ["👎", "Beğenmedim"], ["👏", "Alkış"], ["🙌", "Yaşasın"], ["🤝", "Anlaştık"], ["💪", "Güçlü"],
  ["❤️", "Kalp"], ["🎉", "Kutlama"], ["🔥", "Ateş"], ["✨", "Parıltı"], ["🚀", "Roket"], ["✅", "Tamam"],
  ["👀", "Bakıyorum"], ["💡", "Fikir"], ["📌", "Raptiye"], ["📅", "Takvim"], ["⏰", "Saat"], ["⚠️", "Dikkat"],
];
const columns = 6;

function navigate(event: KeyboardEvent) {
  const offsets: Record<string, number> = { ArrowUp: -columns, ArrowDown: columns, ArrowLeft: -1, ArrowRight: 1 };
  const step = offsets[event.key];
  if (step === undefined || !(event.currentTarget instanceof HTMLElement)) return;
  const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-emoji-option]"));
  const index = options.findIndex((button) => button === document.activeElement);
  if (index < 0) return;
  event.preventDefault();
  options[(index + step + options.length) % options.length]?.focus();
}
</script>

<template>
  <div class="emoji-popover" role="group" aria-label="Emojiler" @keydown="navigate">
    <bl-button v-for="([emoji, label]) in emojis" :key="emoji" class="emoji-option" size="small" variant="tertiary" kind="neutral" data-emoji-option
      :label="label" :title="label" @bl-click="emit('choose', emoji)">{{ emoji }}</bl-button>
  </div>
</template>

<style scoped>
.emoji-popover {
  position: absolute;
  z-index: 3;
  bottom: calc(100% + 8px);
  left: -34px;
  display: grid;
  grid-template-columns: repeat(6, max-content);
  gap: 4px;
  padding: 8px;
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-card);
  box-shadow: 0 6px 18px var(--heavy-shadow);
}
.emoji-popover button {
  display: grid;
  place-items: center;
  height: 33px;
  padding: 0;
  border: 0;
  border-radius: var(--bl-border-radius-m);
  background: transparent;
  font: 19px/1 "Segoe UI Emoji", "Apple Color Emoji", sans-serif;
  cursor: pointer;
}
.emoji-popover button:hover { background: var(--c-hover); }
.emoji-popover button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
</style>
