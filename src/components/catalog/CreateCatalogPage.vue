<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { api } from "../../api";
import { TeamStorePageWriteUnconfirmed, writeTeamIdeasoftPage } from "../../teamIdeasoft";
import { flushTeamStorePages, recordTeamStorePage, storePageWriteTarget, teamStorePageScope, teamStorePageWriteMode } from "../../teamStorePages";
import type { NewStorePage, StorePageDetail } from "../../types";
import ModalShell from "../ModalShell.vue";

const props = defineProps<{ kind: string; title: string; initialName?: string; query?: string }>();
const emit = defineEmits<{ close: []; created: [page: StorePageDetail] }>();
const draft = reactive<NewStorePage>({
  name: props.initialName ?? "", slug: "", pageTitle: "", metaDescription: "", excerpt: "", content: "", publish: false,
});
const busy = ref(false);
const error = ref("");
const needsInventoryCheck = ref(false);
const nameInput = ref<HTMLInputElement | null>(null);
const scope = teamStorePageScope();
const shared = teamStorePageWriteMode();
let app: HTMLElement | null = null;
let mounted = true;

onMounted(() => {
  app = document.getElementById("app");
  nameInput.value?.focus();
});
onBeforeUnmount(() => {
  mounted = false;
  if (app) app.inert = false;
});

async function submit() {
  if (busy.value || needsInventoryCheck.value) return;
  busy.value = true;
  error.value = "";
  try {
    const kind = props.kind;
    const submitted = { ...draft };
    const current = () => teamStorePageScope() === scope && teamStorePageWriteMode() === shared;
    if (!current()) throw new Error("Çalışma alanı değişti. Yeni kayıt penceresini yeniden açın.");
    const target = await storePageWriteTarget();
    if (!mounted) return;
    if (!current() || (shared === "team") !== Boolean(target)) throw new Error("Ortak mağaza bağlantısını kontrol edip yeni kayıt penceresini yeniden açın.");
    let page: StorePageDetail;
    if (target) {
      const result = await writeTeamIdeasoftPage(target, { operation: "page_create", kind, draft: submitted });
      page = {
        kind, remote_id: result.remoteId, revision: 1, team_scope: target.key, ...result.facts,
        draft_page_title: "", draft_meta_description: "", draft_target_keyword: "", draft_showcase: "",
        draft_model: "", draft_at: "", pushed_at: result.facts.pushed_at ?? "", queries: [], impressions: 0, clicks: 0,
      };
      if (!result.recorded) {
        const receipt = result.receipt;
        if (!receipt) throw new TeamStorePageWriteUnconfirmed(`IdeaSoft kaydı oluşturdu (#${page.remote_id}). Ortak listeyi yenilemek için mağaza envanterini çekin.`);
        page = await recordTeamStorePage(target, page, result.facts, receipt).catch(() => {
          throw new TeamStorePageWriteUnconfirmed(`IdeaSoft kaydı oluşturdu (#${page.remote_id}). Ortak kayıt yazılamadı. Mağaza envanterini yenileyin.`);
        });
        void flushTeamStorePages().catch(console.warn);
      }
    } else {
      page = await api.createStorePage(kind, submitted);
    }
    if (!mounted) return;
    if (!current()) throw new TeamStorePageWriteUnconfirmed("Kayıt oluşturuldu. Çalışma alanı değiştiği için kaydı görmek üzere mağaza envanterini yenileyin.");
    emit("created", page);
  } catch (cause) {
    needsInventoryCheck.value = cause instanceof TeamStorePageWriteUnconfirmed;
    error.value = String(cause);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div @keydown.stop @keydown.esc.stop="!busy && emit('close')">
      <ModalShell open scroll icon="plus" :title="title" :label="title" :width="560" :closable="!busy" @close="emit('close')">
        <form id="catalog-create-form" class="catalog-form" @submit.prevent="submit">
          <p v-if="query" class="idea-note">Bu kayıt “{{ query }}” araması için öneriliyor. Adı dilediğiniz gibi değiştirebilirsiniz.</p>
          <fieldset :disabled="busy">
            <label>
              {{ kind === "blog" ? "Yazı başlığı" : kind === "category" ? "Kategori adı" : "Marka adı" }}
              <bl-input :value="draft.name" ref="nameInput" maxlength="255" required @bl-input="draft.name = $event.detail.trim()" />
            </label>
            <bl-input label="URL adı (isteğe bağlı)" label-fixed :value="draft.slug" maxlength="255" pattern="[a-z0-9\-]+" placeholder="ornek-sayfa" @bl-input="draft.slug = $event.detail.trim()" />
            <template v-if="kind === 'blog'">
              <bl-textarea label="Kısa özet" label-fixed :value="draft.excerpt" rows="2" required @bl-input="draft.excerpt = $event.detail.trim()" />
              <bl-textarea label="Yazı metni" label-fixed :value="draft.content" rows="5" required @bl-input="draft.content = $event.detail.trim()" />
            </template>
            <bl-input label="SEO başlığı (isteğe bağlı)" label-fixed :value="draft.pageTitle" maxlength="255" @bl-input="draft.pageTitle = $event.detail.trim()" />
            <bl-textarea label="Meta açıklama (isteğe bağlı)" label-fixed :value="draft.metaDescription" maxlength="160" rows="2" @bl-input="draft.metaDescription = $event.detail.trim()" />
            <bl-checkbox class="publish" :checked="draft.publish" @bl-checkbox-change="draft.publish = $event.detail">Oluşturduğumda mağazada yayınla</bl-checkbox>
          </fieldset>
          <p v-if="error" class="create-error" role="alert">{{ error }}</p>
        </form>
        <template #footer>
          <bl-button icon="plus" type="submit" form="catalog-create-form" :disabled="busy || needsInventoryCheck" :loading="busy">{{ busy ? "Oluşturuluyor…" : draft.publish ? "Oluştur ve yayınla" : "Pasif kayıt oluştur" }}</bl-button>
        </template>
      </ModalShell>
    </div>
  </Teleport>
</template>

<style scoped>
.catalog-form fieldset {
  display: grid;
  gap: 12px;
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.catalog-form label {
  display: grid;
  gap: 4px;
  color: var(--c-mid);
  font-size: var(--bl-font-size-m);
  font-weight: var(--bl-font-weight-medium);
}
.catalog-form .publish {
  display: flex;
  align-items: center;
  gap: 8px;
}
.idea-note {
  margin: 0 0 12px;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--accent-tint);
  color: var(--c-text);
  font-size: var(--bl-font-size-s);
  line-height: 1.5;
}
.create-error {
  color: var(--red);
  overflow-wrap: anywhere;
}
</style>
