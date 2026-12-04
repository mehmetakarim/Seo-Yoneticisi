<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import Icon from "./Icon.vue";

const props = defineProps<{ blob: Blob }>();

const pdfAssets = import.meta.glob<string>([
  "../../node_modules/pdfjs-dist/cmaps/*.bcmap",
  "../../node_modules/pdfjs-dist/standard_fonts/*.pfb",
  "../../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm",
], { eager: true, import: "default", query: "?url&no-inline" });
const pdfAssetFolders = { cMapUrl: "cmaps", standardFontDataUrl: "standard_fonts", wasmUrl: "wasm" };

class BundledPdfData {
  async fetch({ kind, filename }: { kind: keyof typeof pdfAssetFolders; filename: string }) {
    const url = pdfAssets[`../../node_modules/pdfjs-dist/${pdfAssetFolders[kind]}/${filename}`];
    if (!url) throw new Error("Missing PDF rendering asset");
    const response = await fetch(url);
    if (!response.ok) throw new Error("Could not read the PDF rendering asset");
    return new Uint8Array(await response.arrayBuffer());
  }
}

const stage = ref<HTMLElement>();
const paper = ref<HTMLElement>();
const stageWidth = ref(0);
const pdf = shallowRef<PDFDocumentProxy>();
const pageNumber = ref(1);
const pageReady = ref(false);
const documentError = ref("");
const pageError = ref("");
let resize: ResizeObserver | undefined;

onMounted(() => {
  const surface = stage.value!;
  const updateWidth = () => { stageWidth.value = Math.max(1, surface.clientWidth - 28); };
  resize = new ResizeObserver(updateWidth);
  resize.observe(surface);
  updateWidth();
});

onUnmounted(() => resize?.disconnect());

watch(() => props.blob, async (blob, _previous, onCleanup) => {
  pdf.value = undefined;
  pageNumber.value = 1;
  documentError.value = "";
  let active = true;
  let loading: PDFDocumentLoadingTask | undefined;
  onCleanup(() => {
    active = false;
    void loading?.destroy().catch(() => {});
  });

  try {
    const [reader, data] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), blob.arrayBuffer()]);
    if (!active) return;
    reader.GlobalWorkerOptions.workerSrc = workerUrl;
    loading = reader.getDocument({
      data: new Uint8Array(data),
      BinaryDataFactory: BundledPdfData,
      useWorkerFetch: false,
      disableWorkerRendering: true,
      enableXfa: false,
      useSystemFonts: true,
      canvasMaxAreaInBytes: 32 * 1024 * 1024,
      maxImageSize: 32 * 1024 * 1024,
    });
    const loaded = await loading.promise;
    if (active) pdf.value = loaded;
  } catch (error) {
    if (!active) return;
    documentError.value = error instanceof Error && error.name === "PasswordException"
      ? "Bu PDF parola korumalı. İndirip bir PDF okuyucuda açabilirsiniz."
      : "PDF önizlemesi açılamadı. Dosyayı indirebilirsiniz.";
  }
}, { immediate: true });

watch([pdf, pageNumber, stageWidth, paper], async ([doc, number, width, mount], _previous, onCleanup) => {
  pageReady.value = false;
  pageError.value = "";
  if (!doc || width === 0 || !mount) return;
  let active = true;
  let page: PDFPageProxy | undefined;
  let rendering: RenderTask | undefined;
  onCleanup(() => {
    active = false;
    rendering?.cancel();
  });

  try {
    page = await doc.getPage(number);
    if (!active) return;
    const original = page.getViewport({ scale: 1 });
    const scale = Math.min(width / original.width, 2400 / original.height, 2);
    const displayed = page.getViewport({ scale });
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2,
      4096 / Math.max(displayed.width, displayed.height), Math.sqrt(8_000_000 / (displayed.width * displayed.height)));
    const viewport = page.getViewport({ scale: scale * pixelRatio });
    if (!Number.isFinite(viewport.width + viewport.height) || viewport.width <= 0 || viewport.height <= 0) {
      throw new Error("Invalid PDF page size");
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    canvas.style.width = `${displayed.width}px`;
    rendering = page.render({ canvas, viewport, background: "#fff" });
    await rendering.promise;
    if (!active) return;
    mount.replaceChildren(canvas);
    pageReady.value = true;
    if (stage.value) stage.value.scrollTop = 0;
  } catch {
    if (active) pageError.value = "Bu sayfa görüntülenemedi. PDF’yi indirebilirsiniz.";
  } finally {
    page?.cleanup();
  }
}, { flush: "post" });
</script>

<template>
  <section class="pdf-viewer" aria-label="PDF önizlemesi">
    <div v-if="pdf" class="pdf-controls" role="group" aria-label="PDF sayfaları">
      <button
        v-if="pdf.numPages > 1"
        type="button"
        class="secondary-action pdf-nav"
        title="Önceki sayfa"
        aria-label="Önceki sayfa"
        :disabled="pageNumber <= 1"
        @click="pageNumber--"
      ><Icon name="arrowRight" class="pdf-prev" :size="15" /></button>
      <span aria-live="polite">Sayfa {{ pageNumber }} / {{ pdf.numPages }}</span>
      <button
        v-if="pdf.numPages > 1"
        type="button"
        class="secondary-action pdf-nav"
        title="Sonraki sayfa"
        aria-label="Sonraki sayfa"
        :disabled="pageNumber >= pdf.numPages"
        @click="pageNumber++"
      ><Icon name="arrowRight" :size="15" /></button>
    </div>
    <div ref="stage" class="pdf-stage" :tabindex="pageReady ? 0 : undefined" :aria-busy="!pageReady && !documentError && !pageError">
      <div v-show="pageReady" ref="paper" class="pdf-paper" role="img" :aria-label="`PDF sayfası ${pageNumber}`" />
      <p v-if="documentError || pageError" class="pdf-state" role="status">{{ documentError || pageError }}</p>
      <p v-else-if="!pageReady" class="pdf-state" role="status">PDF açılıyor…</p>
    </div>
  </section>
</template>

<style scoped>
.pdf-viewer {
  min-width: 0;
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}
.pdf-controls {
  display: flex;
  min-height: 40px;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 3px 8px;
  border-bottom: 1px solid var(--c-border);
  background: var(--c-card);
  color: var(--c-soft);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.pdf-nav { width: 30px; height: 30px; padding: 0; justify-content: center; }
.pdf-nav:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.pdf-prev { transform: rotate(180deg); }
.pdf-stage {
  position: relative;
  min-height: 0;
  flex: 1;
  height: clamp(220px, 54vh, 720px);
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable both-edges;
  padding: 14px;
}
.pdf-stage:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.pdf-paper { display: flex; justify-content: center; }
.pdf-paper :deep(canvas) { display: block; max-width: 100%; height: auto; background: #fff; }
.pdf-state {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  padding: 18px;
  color: var(--c-soft);
  text-align: center;
}
</style>
