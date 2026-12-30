/**
 * Açılış animasyonunun iskeleti gerçek ekrandan ölçülür: kenarlıklar çizgi, yazılar ince
 * şerit, renkli öğeler kendi renginde dolgu olur. Böylece çizim düzleştiğinde her çizgi
 * altındaki gerçek öğenin üstüne denk gelir. Son ölçüm saklanır; bir sonraki açılışta
 * ekran daha yüklenmeden aynı iskelet çizilebilir.
 */

/** Katman: 0 pencere çerçevesi ve büyük bölmeler · 1 kartlar ve yazılar · 2 renkli vurgular. */
export type IntroShape =
  | { t: "r"; l: 0 | 1 | 2; x: number; y: number; w: number; h: number; r: number }
  | { t: "l"; l: 0 | 1 | 2; x: number; y: number; w: number; h: number }
  | { t: "f"; l: 0 | 1 | 2; x: number; y: number; w: number; h: number; r: number; c: string; o: number };

export interface IntroLayout { w: number; h: number; shapes: IntroShape[] }

export const INTRO_LAYOUT_KEY = "startup-intro-layout-v2";
/** Çok kalabalık bir ekran animasyonu ağırlaştırmasın. */
const MAX_SHAPES = 700;

type Rgba = [number, number, number, number];

function rgba(value: string): Rgba | null {
  const parts = value.match(/[\d.]+/g)?.map(Number);
  if (!parts || parts.length < 3 || !/^(rgb|color)/.test(value)) return null;
  // `color(srgb r g b / a)` 0–1 aralığında gelir.
  const scale = value.startsWith("color") ? 255 : 1;
  return [parts[0] * scale, parts[1] * scale, parts[2] * scale, parts[3] ?? 1];
}

/** Gri olmayan, yeterince doygun renk mi? Vurgu sayılacakları kart zemininden ayırır. */
function chromatic([r, g, b, a]: Rgba): boolean {
  const max = Math.max(r, g, b);
  return a > 0.25 && max > 40 && (max - Math.min(r, g, b)) / max > 0.3;
}

const round = (value: number) => Math.round(value * 2) / 2;

export function measureIntroLayout(root: Element, skip?: Element | null): IntroLayout {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const shapes: IntroShape[] = [];
  const inView = (box: DOMRect) => box.width >= 1 && box.height >= 1 && box.right > 0 && box.bottom > 0 && box.left < w && box.top < h;
  const big = (box: DOMRect) => box.width * box.height > w * h * 0.25 || box.width > w * 0.6 || box.height > h * 0.6;

  /** Zeminiyle aynı renkteki kenarlık görünmez; çizilirse gerçek ekranda olmayan bir kutu çıkar. */
  const same = (a: Rgba, b: Rgba) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 24;

  const visit = (el: Element, behind: Rgba) => {
    if (shapes.length >= MAX_SHAPES || el === skip) return;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) < 0.05) return;
    const box = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    const visible = inView(box);
    if (visible) {
      const layer = big(box) ? 0 : 1;
      const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, box.height / 2, box.width / 2);
      const fill = rgba(style.backgroundColor);
      const ground = fill && fill[3] > 0.5 ? fill : behind;
      const text = rgba(style.color);

      if (tag === "bl-icon" || tag === "svg" || tag === "img") {
        const d = Math.min(box.width, box.height) * 0.72;
        shapes.push({ t: "f", l: 2, x: round(box.left + (box.width - d) / 2), y: round(box.top + (box.height - d) / 2), w: round(d), h: round(d),
          r: round(d / 2), c: style.color, o: text && chromatic(text) ? 0.95 : 0.5 });
        return;
      }
      if (fill && chromatic(fill) && !big(box)) {
        shapes.push({ t: "f", l: 2, x: round(box.left), y: round(box.top), w: round(box.width), h: round(box.height), r: round(radius), c: style.backgroundColor, o: 1 });
      }
      const sides = (["Top", "Right", "Bottom", "Left"] as const).map((side) => {
        const color = rgba(style[`border${side}Color`]);
        return parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== "none" && !!color && color[3] > 0.05
          && !same(color, ground) && !same(color, behind);
      });
      if (sides.every(Boolean)) {
        shapes.push({ t: "r", l: layer, x: round(box.left), y: round(box.top), w: round(box.width), h: round(box.height), r: round(radius) });
      } else {
        if (sides[0]) shapes.push({ t: "l", l: layer, x: round(box.left), y: round(box.top), w: round(box.width), h: 0 });
        if (sides[2]) shapes.push({ t: "l", l: layer, x: round(box.left), y: round(box.bottom), w: round(box.width), h: 0 });
        if (sides[3]) shapes.push({ t: "l", l: layer, x: round(box.left), y: round(box.top), w: 0, h: round(box.height) });
        if (sides[1]) shapes.push({ t: "l", l: layer, x: round(box.right), y: round(box.top), w: 0, h: round(box.height) });
      }
      // Baklava düğmesi ve girdisi kendi gölge ağacında çizilir; dışarıdan yalnızca kutusu görünür.
      // Kenarlıksız (tertiary) düğmenin kutusu ekranda görünmez; çizilmez.
      if ((tag === "bl-button" && el.getAttribute("variant") !== "tertiary") || tag === "bl-input" || tag === "bl-select" || tag === "input" || tag === "textarea") {
        shapes.push({ t: "r", l: 1, x: round(box.left), y: round(box.top), w: round(box.width), h: round(box.height), r: Math.min(8, box.height / 2) });
      }
    }
    // Ekranın tamamen dışındaki dalları gezme (kaydırılmış uzun listeler).
    if (!visible && box.width > 0 && box.height > 0) return;

    const own = rgba(style.backgroundColor);
    const below = own && own[3] > 0.5 ? own : behind;
    for (const node of el.childNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) visit(node as Element, below);
      else if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim() && visible) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const color = rgba(style.color);
        const strong = Number(style.fontWeight) >= 600;
        for (const line of range.getClientRects()) {
          if (!inView(line) || line.width < 3 || shapes.length >= MAX_SHAPES) continue;
          const thick = Math.max(2, Math.min(9, line.height * 0.3));
          shapes.push({ t: "f", l: color && chromatic(color) ? 2 : 1, x: round(line.left), y: round(line.top + (line.height - thick) / 2), w: round(line.width), h: round(thick),
            r: round(thick / 2), c: style.color, o: color && chromatic(color) ? 0.95 : strong ? 0.6 : 0.34 });
        }
      }
    }
  };
  visit(root, rgba(getComputedStyle(document.body).backgroundColor) ?? [0, 0, 0, 1]);
  return { w, h, shapes };
}

/** Ekran hâlâ yükleniyor mu? Yükleme göstergesi görünürken ölçülen iskelet boş bir ekran olurdu. */
export function screenBusy(root: Element): boolean {
  return [...root.querySelectorAll("bl-spinner")].some((spinner) => {
    const box = spinner.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < window.innerHeight;
  });
}

export function saveIntroLayout(storage: Pick<Storage, "setItem">, layout: IntroLayout) {
  try { storage.setItem(INTRO_LAYOUT_KEY, JSON.stringify(layout)); } catch { /* Yer yoksa bir sonraki açılış ekranı bekleyip ölçer. */ }
}

/** Saklı iskelet yalnızca pencere aynı boyuttaysa kullanılır; yoksa çizgiler ekrana oturmaz. */
export function loadIntroLayout(storage: Pick<Storage, "getItem">, w: number, h: number): IntroLayout | null {
  try {
    const layout = JSON.parse(storage.getItem(INTRO_LAYOUT_KEY) ?? "null") as IntroLayout | null;
    if (!layout || !Array.isArray(layout.shapes) || !layout.shapes.length) return null;
    return Math.abs(layout.w - w) <= 2 && Math.abs(layout.h - h) <= 2 ? layout : null;
  } catch {
    return null;
  }
}
