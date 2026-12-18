<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useStore } from "../store";
import { teamAccessIssue, teamUser, teamWorkspace } from "../teamConnection";
import { chatBodyParts, loadChatLinkPreview, type ChatLink, type YouTubeVideo } from "../teamChatLinks";
import { parseChatProduct } from "../teamChatProduct";
import Icon from "./Icon.vue";

const props = defineProps<{ body: string; workspace: string }>();
const emit = defineEmits<{ "play-video": [video: YouTubeVideo] }>();
const store = useStore();
const product = computed(() => parseChatProduct(props.body));
const canOpenProduct = computed(() => Boolean(teamUser.value && props.workspace
  && props.workspace === teamWorkspace.value && !teamAccessIssue.value));
const catalogProduct = computed(() => canOpenProduct.value && store.productCatalogRevision !== null
  ? store.allRows.find(({ sku }) => sku === product.value?.sku)
  : null);
const productName = computed(() => catalogProduct.value?.name || product.value?.name || "");
const failedImage = ref("");
const productImage = computed(() => catalogProduct.value?.img_url !== failedImage.value
  ? catalogProduct.value?.img_url : null);
const openingProduct = ref(false);
const parts = computed(() => product.value ? [] : chatBodyParts(props.body));
const featured = computed(() => parts.value.find((part) => part.link?.video)?.link ??
  parts.value.find((part) => part.link)?.link);
const previewCard = ref<HTMLElement>();
const preview = shallowRef<Awaited<ReturnType<typeof loadChatLinkPreview>>>(null);

watch([featured, previewCard], ([link, card], _previous, onCleanup) => {
  preview.value = null;
  if (!link || !card) return;
  let current = true;
  let observer: IntersectionObserver | undefined;
  const load = () => {
    observer?.disconnect();
    void loadChatLinkPreview(link).then((result) => {
      if (current) preview.value = result;
    });
  };
  if (typeof IntersectionObserver === "undefined") load();
  else {
    observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) load();
    }, { root: card.closest("[data-chat-member]"), rootMargin: "100px" });
    observer.observe(card);
  }
  onCleanup(() => {
    current = false;
    observer?.disconnect();
  });
}, { flush: "post" });

async function openProduct() {
  if (!product.value || !canOpenProduct.value || openingProduct.value) return;
  openingProduct.value = true;
  try {
    await store.openChatProduct(product.value.sku, props.workspace);
  } finally {
    openingProduct.value = false;
  }
}

async function followLink(event: MouseEvent, link: ChatLink) {
  if (link.video) {
    event.preventDefault();
    emit("play-video", link.video);
    return;
  }
  if (!isTauri()) return;
  event.preventDefault();
  try {
    await openUrl(link.url.href);
  } catch {
    store.toast("Bağlantı açılamadı.", "error");
  }
}
</script>

<template>
  <button
    v-if="product"
    type="button"
    class="link-preview product-preview"
    :aria-label="`${productName} ürününü katalogda aç`"
    :aria-busy="openingProduct"
    :disabled="!canOpenProduct || openingProduct"
    @click="openProduct"
  >
    <span class="product-thumbnail">
      <img v-if="productImage" :key="productImage" :src="productImage" alt="" loading="lazy" decoding="async"
        referrerpolicy="no-referrer" @error="failedImage = productImage ?? ''" />
      <Icon v-else name="box" :size="18" aria-hidden="true" />
    </span>
    <span class="preview-info product-info">
      <strong class="product-name" :title="productName">{{ productName }}</strong>
      <span class="product-sku" :title="product.sku">{{ product.sku }}</span>
    </span>
    <Icon class="product-arrow" name="arrowRight" :size="15" aria-hidden="true" />
  </button>
  <p v-else-if="parts.length" class="message-copy"><template v-for="(part, index) in parts" :key="index"><a
    v-if="part.link"
    :href="part.link.url.href"
    rel="noopener noreferrer"
    :target="part.link.video ? undefined : '_blank'"
    @click="followLink($event, part.link)"
  >{{ part.text }}</a><template v-else>{{ part.text }}</template></template></p>

  <button
    v-if="featured?.video"
    ref="previewCard"
    type="button"
    class="link-preview video-preview"
    aria-label="YouTube videosunu aç"
    @click="emit('play-video', featured.video)"
  >
    <img v-if="preview?.image" :src="preview.image" alt="" />
    <span class="video-play" aria-hidden="true">▶</span>
    <span class="video-source">YouTube</span>
  </button>

  <a
    v-else-if="featured"
    ref="previewCard"
    :href="featured.url.href"
    target="_blank"
    rel="noopener noreferrer"
    class="link-preview website-preview"
    @click="followLink($event, featured)"
  >
    <span class="website-thumbnail">
      <img v-if="preview?.image" :src="preview.image" alt="" />
      <Icon v-else name="link" :size="17" aria-hidden="true" />
    </span>
    <span class="preview-info">
      <span v-if="preview?.title" class="website-host">{{ featured.url.hostname }}</span>
      <strong class="website-title" :title="preview?.title || featured.url.hostname">{{ preview?.title || featured.url.hostname }}</strong>
      <span v-if="preview?.description || featured.url.pathname !== '/'" class="website-description" :title="preview?.description || featured.url.pathname">{{ preview?.description || featured.url.pathname }}</span>
    </span>
  </a>
</template>

<style scoped>
.message-copy {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.message-copy a {
  color: var(--badge-bekliyor-c);
  text-underline-offset: 2px;
}
.link-preview {
  display: block;
  width: 100%;
  min-width: 0;
  margin-top: 8px;
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-input);
  color: var(--c-text);
  overflow: hidden;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}
.link-preview:hover {
  border-color: var(--accent);
}
.link-preview:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.website-preview {
  display: grid;
  grid-template-columns: 58px minmax(0, 1fr);
  align-items: stretch;
}
.website-thumbnail {
  display: grid;
  min-width: 0;
  height: 60px;
  place-items: center;
  background: var(--soft-neutral-bg);
  color: var(--c-mid);
}
.website-thumbnail img,
.video-preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.preview-info {
  display: grid;
  align-content: center;
  min-width: 0;
  gap: 1px;
  padding: 4px 8px;
}
.preview-info > span,
.preview-info > strong {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.website-host, .website-description {
  color: var(--c-mid);
  font-size: var(--bl-font-size-xs);
}
.website-title {
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-semibold);
}
.product-preview {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) auto;
  align-items: center;
  width: 228px;
  max-width: 100%;
  min-height: 54px;
  margin: 0;
  padding: 4px 8px 4px 4px;
}
.product-preview:disabled {
  cursor: default;
}
.product-preview:disabled:hover {
  border-color: var(--c-border);
}
.product-thumbnail {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: var(--bl-border-radius-m);
  overflow: hidden;
  background: var(--soft-neutral-bg);
  color: var(--c-mid);
}
.product-thumbnail img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.product-info {
  gap: 2px;
}
.product-name {
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-semibold);
}
.product-sku {
  color: var(--c-mid);
  font-size: var(--bl-font-size-xs);
  font-weight: var(--bl-font-weight-medium);
}
.product-arrow {
  color: var(--accent);
}
.product-preview:disabled .product-arrow {
  color: var(--c-mid);
}
.video-preview {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 9;
  padding: 0;
  background: var(--c-panel);
}
.video-preview img {
  position: absolute;
  inset: 0;
}
.video-play {
  position: relative;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.77);
  color: #fff;
  font-size: var(--bl-font-size-m);
}
.video-source {
  position: absolute;
  left: 7px;
  bottom: 7px;
  padding: 2px 8px;
  border-radius: var(--bl-border-radius-s);
  background: rgba(0, 0, 0, 0.77);
  color: #fff;
  font-size: var(--bl-font-size-xs);
  font-weight: var(--bl-font-weight-semibold);
}
</style>
