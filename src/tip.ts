import type { Directive } from "vue";

/**
 * `v-tip="metin"`: öğeye Baklava ipucu (bl-tooltip) bağlar. `v-tip.bottom` balonu alta açar.
 *
 * İpucu öğesi gövdeye eklenir ve hedefini `target` ile bulur; böylece şablonların yapısı
 * değişmez ve balon kaydırma kaplarını taşırmaz (eski sahte öğeli balonların sorunu).
 */
type Tooltip = HTMLElement & { target: Element; placement: string };
type Host = HTMLElement & { _tip?: Tooltip };

function sync(el: Host, value: unknown, bottom: boolean) {
  const text = value ? String(value) : "";
  if (!text) {
    el._tip?.remove();
    el._tip = undefined;
    return;
  }
  if (!el._tip) {
    const tooltip = document.createElement("bl-tooltip") as Tooltip;
    tooltip.target = el;
    tooltip.placement = bottom ? "bottom" : "top";
    // Pencerelerin (bl-dialog) üstünde de görünsün.
    tooltip.style.setProperty("--bl-index-tooltip", "700");
    document.body.appendChild(tooltip);
    el._tip = tooltip;
  }
  el._tip.textContent = text;
}

export const tip: Directive<Host, unknown> = {
  mounted: (el, binding) => sync(el, binding.value, !!binding.modifiers.bottom),
  updated: (el, binding) => sync(el, binding.value, !!binding.modifiers.bottom),
  unmounted: (el) => {
    el._tip?.remove();
    el._tip = undefined;
  },
};
