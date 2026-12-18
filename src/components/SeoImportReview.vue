<script setup lang="ts">
import { invoke } from "@tauri-apps/api/core";
import { computed, ref, watch } from "vue";
import { teamAccessIssue, teamClient, teamProject, teamReachable, teamSession, teamUser, teamWorkspace } from "../teamConnection";
import Icon from "./Icon.vue";

type Source = "local" | "backup";
type Draft = Record<string, unknown>;
type Selection = { sku: string; name: string; active: boolean; current: { draft: Draft; revision: number } | null; sources: Record<Source, Draft | null> };
const props = defineProps<{ initialBatch: string | null; workspaceName: string }>();
const emit = defineEmits<{ applying: [boolean]; records: [boolean]; choose: [] }>();
const batches = ref<{ id: string; created_at: string }[]>([]);
const listLoaded = ref(false);
const retryList = ref(0);
const batch = ref("");
const skus = ref<string[]>([]);
const sourceBySku = ref<Record<string, number>>({});
const sourceFilter = ref<"all" | "both" | "local" | "backup">("all");
const sku = ref("");
const search = ref("");
const choice = ref<Source | null>(null);
const detail = ref<Selection | null>(null);
const listLoading = ref(false);
const rowsLoading = ref(false);
const detailLoading = ref(false);
const importScope = computed(() => !teamAccessIssue.value && teamProject.value && teamUser.value && teamWorkspace.value
  ? JSON.stringify([teamProject.value, teamUser.value, teamWorkspace.value, "seo-import-review"]) : "");
const local = <T>(scope: string, request: object) => invoke<T>("team_cache", { scope, request });
const loading = computed(() => listLoading.value || rowsLoading.value || detailLoading.value);
const saving = ref(false);
const error = ref("");
const savedRevision = ref<number | null>(null);
const differencesOnly = ref(true);
let retry: { key: string; operation: string } | undefined;

const labels: Record<Source, string> = { local: "Aktaran cihazın kopyası", backup: "Seçilen yedek" };
const names: Record<string, string> = {
  target_keyword: "Hedef kelime", draft_title: "Sayfa başlığı", draft_descriptions: "Meta açıklama",
  draft_details: "Ürün açıklaması", draft_keywords: "Meta anahtar kelimeleri", draft_search_keywords: "Site içi arama kelimeleri",
  tech_specs_json: "Teknik tablo", tech_source_text: "Teknik tablo kaynak metni",
  meta_history_json: "Meta geçmişi", details_history_json: "Açıklama geçmişi", tech_history_json: "Teknik tablo geçmişi",
  meta_status: "Meta durumu", details_status: "Açıklama durumu", tech_status: "Teknik tablo durumu",
};
const fields = computed(() => {
  const record = detail.value;
  if (!record) return [];
  const sources = [record.current?.draft, record.sources.local, record.sources.backup].filter(Boolean);
  return [...new Set(sources.flatMap((draft) => Object.keys(draft ?? {})))].filter((field) =>
    !differencesOnly.value || sources.length < 2
    || new Set(sources.map((draft) => JSON.stringify(draft?.[field]))).size > 1,
  );
});
const matchesCurrent = computed(() => {
  const record = detail.value;
  if (!record?.current || !choice.value) return false;
  return JSON.stringify(record.current.draft) === JSON.stringify(record.sources[choice.value]);
});
const visibleSkus = computed(() => {
  const term = search.value.trim().toLocaleLowerCase("tr");
  const mask = { all: 0, local: 1, backup: 2, both: 3 }[sourceFilter.value];
  return skus.value.filter((item) => (!mask || sourceBySku.value[item] === mask)
    && item.toLocaleLowerCase("tr").includes(term));
});
const selectedIndex = computed(() => visibleSkus.value.indexOf(sku.value));
const sourceCounts = computed(() => {
  const counts = { local: 0, backup: 0, both: 0 };
  for (const mask of Object.values(sourceBySku.value)) {
    if (mask === 1) counts.local++;
    if (mask === 2) counts.backup++;
    if (mask === 3) counts.both++;
  }
  return counts;
});
watch(visibleSkus, (visible) => {
  if (sku.value && !visible.includes(sku.value) && !saving.value) sku.value = "";
});

watch(() => batches.value.length > 0, (present) => emit("records", present), { immediate: true });
watch([importScope, teamClient, teamReachable, retryList], async ([scope, client, reachable], previous, cleanup) => {
  let active = true;
  cleanup(() => { active = false; });
  if (scope !== previous?.[0]) {
    batches.value = [];
    batch.value = "";
    listLoaded.value = false;
    detail.value = null;
  }
  error.value = "";
  listLoading.value = !!scope;
  if (!scope) return;
  const workspace = teamWorkspace.value;
  const apply = (rows: typeof batches.value) => {
    batches.value = rows;
    listLoaded.value = true;
    const selection = batch.value || props.initialBatch;
    batch.value = rows.find((item) => item.id === selection)?.id ?? rows[0]?.id ?? "";
  };
  try {
    const saved = await local<typeof batches.value | null>(scope, { action: "read", key: "batches" }).catch(() => null);
    if (!active) return;
    if (saved) apply(saved);
    if (!client || reachable === false) return;
    const added = new Map(saved?.map((item) => [item.id, item]));
    const watermark = saved?.[0]?.created_at;
    for (let offset = 0; ; offset += 100) {
      const query = client.from("team_seo_imports").select("id,created_at").eq("workspace_id", workspace)
        .order("created_at", { ascending: false }).order("id").range(offset, offset + 99).retry(false);
      if (watermark) query.gte("created_at", watermark);
      const result = await query;
      if (!active) return;
      if (result.error) throw new Error("Hazırlanan SEO aktarımları okunamadı.");
      for (const item of result.data) added.set(item.id, item);
      if (!watermark || result.data.length < 100) break;
    }
    const rows = [...added.values()].sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)).slice(0, 100);
    apply(rows);
    void local(scope, { action: "write", key: "batches", data: rows }).catch(() => {});
  } catch {
    if (active) error.value = "Hazırlanan SEO aktarımları okunamadı.";
  } finally {
    if (active) listLoading.value = false;
  }
}, { immediate: true });

watch([batch, importScope, teamReachable], async ([id, scope, reachable], previous, cleanup) => {
  let active = true;
  cleanup(() => { active = false; });
  if (id !== previous?.[0] || scope !== previous?.[1]) {
    skus.value = [];
    sourceBySku.value = {};
    sourceFilter.value = "all";
    sku.value = "";
    search.value = "";
    detail.value = null;
  }
  rowsLoading.value = !!id && !!scope;
  if (!id || !scope) return;
  const key = `batch:${id}:rows`;
  const apply = (rows: Record<string, number>) => {
    sourceBySku.value = rows;
    skus.value = Object.keys(rows);
  };
  try {
    const saved = await local<Record<string, number> | null>(scope, { action: "read", key }).catch(() => null);
    if (!active) return;
    if (saved) {
      apply(saved);
      return;
    }
    const client = teamClient.value;
    if (!client || reachable === false) return;
    const found = new Map<string, number>();
    const workspace = teamWorkspace.value;
    for (let offset = 0; ; offset += 200) {
      const page = await client.from("team_seo_import_rows").select("sku,source").eq("workspace_id", workspace)
        .eq("import_id", id).order("sku").order("source").range(offset, offset + 199).retry(false);
      if (!active) return;
      if (page.error) throw new Error("Hazırlanan ürün kodları okunamadı.");
      for (const row of page.data) found.set(row.sku, (found.get(row.sku) ?? 0) | (row.source === "local" ? 1 : 2));
      if (page.data.length < 200) break;
    }
    const data = Object.fromEntries(found);
    apply(data);
    void local(scope, { action: "write", key, data }).catch(() => {});
  } catch {
    if (active) error.value = "Hazırlanan ürün kodları okunamadı.";
  } finally {
    if (active) rowsLoading.value = false;
  }
});

let request = 0;
async function readProduct() {
  const sequence = ++request;
  detail.value = null;
  choice.value = null;
  savedRevision.value = null;
  const scope = importScope.value;
  const workspace = teamWorkspace.value;
  const id = batch.value;
  const selected = sku.value;
  detailLoading.value = !!scope && !!id && !!selected;
  if (!scope || !id || !selected) return;
  const key = `batch:${id}:product:${selected}`;
  const current = () => sequence === request && scope === importScope.value && id === batch.value && selected === sku.value;
  try {
    const saved = await local<Selection | null>(scope, { action: "read", key }).catch(() => null);
    if (!current()) return;
    if (saved) detail.value = saved;
    const client = teamClient.value;
    if (!client || teamReachable.value === false) return;
    const [catalog, revision, staged] = await Promise.all([
      client.from("team_catalog").select("name,active").eq("workspace_id", workspace).eq("sku", selected).maybeSingle().retry(false),
      client.from("team_product_seo").select("revision").eq("workspace_id", workspace).eq("sku", selected).maybeSingle().retry(false),
      saved ? null : client.from("team_seo_import_rows").select("source,draft").eq("workspace_id", workspace)
        .eq("import_id", id).eq("sku", selected).retry(false),
    ]);
    if (!current()) return;
    if (catalog.error || revision.error || staged?.error) throw new Error("Ürün ve taslaklar karşılaştırılamadı.");
    let seo = saved?.current ?? null;
    if (revision.data && seo?.revision !== revision.data.revision) {
      const result = await client.from("team_product_seo").select("draft,revision")
        .eq("workspace_id", workspace).eq("sku", selected).maybeSingle().retry(false);
      if (!current()) return;
      if (result.error) throw new Error("Ortak taslak okunamadı.");
      seo = result.data;
    } else if (!revision.data) seo = null;
    const data: Selection = {
      sku: selected, name: catalog.data?.name ?? selected, active: catalog.data?.active === true, current: seo,
      sources: saved?.sources ?? {
        local: staged?.data?.find((row) => row.source === "local")?.draft ?? null,
        backup: staged?.data?.find((row) => row.source === "backup")?.draft ?? null,
      },
    };
    detail.value = data;
    void local(scope, { action: "write", key, data }).catch(() => {});
  } catch {
    if (current()) error.value = "Ürün ve taslaklar karşılaştırılamadı.";
  } finally {
    if (current()) detailLoading.value = false;
  }
}
watch([sku, teamReachable], () => { void readProduct(); });

async function applyDraft() {
  const client = teamClient.value;
  const workspace = teamWorkspace.value;
  const user = teamSession.value?.user.id;
  const selected = detail.value;
  const source = choice.value;
  const importId = batch.value;
  if (loading.value || saving.value || !importScope.value || teamReachable.value === false || matchesCurrent.value || !client || !workspace
    || !user || !importId || !selected?.active || !source || !selected.sources[source]) return;
  const expected = selected.current?.revision ?? null;
  const key = JSON.stringify([workspace, user, importId, selected.sku, source, expected]);
  if (retry?.key !== key) retry = { key, operation: crypto.randomUUID() };
  saving.value = true;
  emit("applying", true);
  error.value = "";
  const matches = () => client === teamClient.value && workspace === teamWorkspace.value && user === teamSession.value?.user.id;
  try {
    const result = await client.rpc("team_apply_seo_import", {
      target_workspace: workspace, operation_id: retry.operation, target_import: importId,
      target_sku: selected.sku, source_choice: source, expected_revision: expected,
    });
    if (!matches()) return;
    if (result.error?.code === "PT409") {
      await readProduct();
      error.value = "Ortak taslak değişti. Güncel sürümü inceleyip seçimi yeniden yapın.";
      return;
    }
    if (result.error || typeof result.data !== "number") {
      error.value = "Uygulama doğrulanamadı. Aynı seçimi yeniden deneyebilirsiniz.";
      return;
    }
    detail.value = { ...selected, current: { draft: selected.sources[source]!, revision: result.data } };
    void local(importScope.value, { action: "write", key: `batch:${importId}:product:${selected.sku}`, data: detail.value }).catch(() => {});
    savedRevision.value = result.data;
    choice.value = null;
  } catch {
    if (matches()) error.value = "Uygulama doğrulanamadı. Aynı seçimi yeniden deneyebilirsiniz.";
  } finally {
    saving.value = false;
    emit("applying", false);
  }
}

function show(value: unknown) {
  return value == null ? "—" : typeof value === "string" ? value : JSON.stringify(value, null, 2);
}
</script>

<template>
  <div v-if="batches.length" class="review-controls">
    <label>Hazırlanan aktarım
      <bl-select :value="batch" :disabled="saving" @bl-select="batch = $event.detail?.value ?? batch">
        <bl-select-option v-for="item in batches" :key="item.id" :value="item.id">
          {{ new Date(item.created_at).toLocaleString("tr-TR") }} · {{ item.id.slice(0, 8) }}
        </bl-select-option>
      </bl-select>
    </label>
    <label v-if="batch">SKU filtrele
      <bl-input :value="search" placeholder="Ürün kodu" :disabled="saving" @bl-input="search = $event.detail" />
    </label>
    <label v-if="batch">Ürün
      <bl-select :value="sku || '__none'" :disabled="saving || !visibleSkus.length" @bl-select="sku = $event.detail?.value === '__none' ? '' : $event.detail?.value">
        <bl-select-option value="__none">{{ search && !visibleSkus.length ? "Eşleşen SKU yok" : "Ürün seçin" }}</bl-select-option>
        <bl-select-option v-for="code in visibleSkus" :key="code" :value="code">{{ code }}</bl-select-option>
      </bl-select>
    </label>
  </div>
  <div v-if="skus.length" class="review-filters" aria-label="SEO kayıtlarını kaynağa göre filtrele">
    <bl-button v-for="filter in [
      { key: 'all', label: 'Tümü', count: skus.length },
      { key: 'both', label: 'İki kaynakta', count: sourceCounts.both },
      { key: 'local', label: 'Yalnız aktaran cihaz', count: sourceCounts.local },
      { key: 'backup', label: 'Yalnız yedek', count: sourceCounts.backup },
    ] as const" :key="filter.key" :variant="sourceFilter === filter.key ? 'primary' : 'secondary'" kind="neutral" size="small" :aria-pressed="sourceFilter === filter.key" :disabled="saving" @bl-click="sourceFilter = filter.key">{{ filter.label }} <span>{{ filter.count }}</span></bl-button>
  </div>
  <p v-if="loading" role="status" class="review-note"><Icon name="loader" :size="14" class="spin" aria-hidden="true" /> {{ detailLoading ? "Ürün taslakları karşılaştırılıyor…" : rowsLoading ? "Aktarımdaki ürünler yükleniyor…" : "Hazırlanan aktarımlar eşitleniyor…" }}</p>
  <p v-if="error" role="alert" class="review-note warning">{{ error }}</p>
  <bl-button v-if="error && !listLoaded && teamReachable !== false" variant="secondary" kind="neutral" class="review-retry" @bl-click="retryList++">Yeniden dene</bl-button>
  <div v-if="listLoaded && !batches.length && !loading && !error" class="review-empty">
    <span class="review-empty-icon"><Icon name="database" :size="19" aria-hidden="true" /></span>
    <div>
      <strong>Hazırlanan aktarım yok</strong>
      <p>Diğer cihazın SQLite yedeğini seçip karşılaştırın. Supabase’te hazırladığınız kayıtlar burada görünür.</p>
    </div>
    <bl-button icon="upload" @bl-click="emit('choose')">SQLite yedeği seç</bl-button>
  </div>
  <template v-if="detail">
    <div class="review-product">
      <strong>{{ detail.name }}</strong>
      <span>{{ workspaceName }} · {{ detail.current ? `Ortak taslak v${detail.current.revision}` : "Ortak taslak henüz yok" }}</span>
    </div>
    <p v-if="!detail.active" class="review-note warning">Ürün etkin ortak katalogda bulunamadı. Kaynak kayıtları inceleme alanında duruyor.</p>
    <div class="review-tools">
      <bl-checkbox :checked="differencesOnly" @bl-checkbox-change="differencesOnly = $event.detail">Yalnız farklı alanları göster</bl-checkbox>
      <bl-button v-if="selectedIndex >= 0 && selectedIndex < visibleSkus.length - 1" variant="secondary" kind="neutral" :disabled="saving" @bl-click="sku = visibleSkus[selectedIndex + 1]">Sonraki SKU</bl-button>
    </div>
    <p v-if="!fields.length" class="review-note">Karşılaştırılan kayıtlarda alan farkı yok.</p>
    <div v-else class="review-table om-scroll">
      <bl-table class="dense" aria-label="SEO taslakları karşılaştırması">
        <bl-table-header><bl-table-row>
          <bl-table-header-cell>SEO alanı</bl-table-header-cell>
          <bl-table-header-cell>Güncel ortak taslak</bl-table-header-cell>
          <bl-table-header-cell>{{ labels.local }}</bl-table-header-cell>
          <bl-table-header-cell>{{ labels.backup }}</bl-table-header-cell>
        </bl-table-row></bl-table-header>
        <bl-table-body>
          <bl-table-row v-for="field in fields" :key="field">
            <bl-table-cell class="row-head">{{ names[field] ?? field.replace(/_/g, " ") }}</bl-table-cell>
            <bl-table-cell><pre>{{ show(detail.current?.draft[field]) }}</pre></bl-table-cell>
            <bl-table-cell><pre>{{ show(detail.sources.local?.[field]) }}</pre></bl-table-cell>
            <bl-table-cell><pre>{{ show(detail.sources.backup?.[field]) }}</pre></bl-table-cell>
          </bl-table-row>
        </bl-table-body>
      </bl-table>
    </div>
    <p v-if="savedRevision !== null" role="status" class="review-note">Ortak taslak v{{ savedRevision }} kaydedildi.</p>
    <div v-if="detail.active && savedRevision === null" class="review-action">
      <label>Uygulanacak kaynak
        <bl-select :value="choice ?? '__none'" :disabled="saving" @bl-select="choice = $event.detail?.value === '__none' ? null : $event.detail?.value">
          <bl-select-option value="__none">Kaynak seçin</bl-select-option>
          <bl-select-option v-if="detail.sources.local" value="local">{{ labels.local }}</bl-select-option>
          <bl-select-option v-if="detail.sources.backup" value="backup">{{ labels.backup }}</bl-select-option>
        </bl-select>
      </label>
      <bl-button :disabled="!choice || loading || saving || matchesCurrent || teamReachable === false" @bl-click="applyDraft" :loading="saving">{{ saving ? "Uygulanıyor…" : "Ortak taslağa uygula" }}</bl-button>
    </div>
    <p v-if="matchesCurrent" class="review-note">Seçili kaynak güncel ortak taslakla aynı.</p>
    <p v-else-if="teamReachable === false" class="review-note warning">Uygulamak için Supabase bağlantısı gerekli.</p>
  </template>
</template>

<style scoped>
.review-controls { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.review-controls label, .review-action label { display: grid; gap: 5px; font-size: 12px; color: var(--c-mid); min-width: 0; }
.review-controls .fx, .review-action .fx {
  width: 100%;
  min-width: 0;
  height: 38px;
  padding: 0 10px;
  border: 1px solid var(--c-border);
  border-radius: 9px;
  background: var(--c-input);
  color: var(--c-text);
  font: inherit;
  font-size: 13px;
  outline: none;
}
.review-controls .fx:disabled, .review-action .fx:disabled { opacity: 0.55; }
.review-empty {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 12px;
  align-items: start;
  padding: 14px;
  border: 1px solid var(--c-border);
  border-radius: 10px;
  background: var(--c-panel);
  font-size: 13px;
}
.review-empty p { margin: 4px 0 0; color: var(--c-mid); line-height: 1.5; }
.review-empty-icon { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 8px; background: var(--accent-tint); color: var(--accent); }
.review-empty :is(button, bl-button) { grid-column: 2; justify-self: start; }
.review-retry { align-self: flex-start; }
.review-product { display: grid; gap: 4px; font-size: 14px; }
.review-product span { color: var(--c-soft); font-size: 12px; }
.review-table { overflow: auto; }
.review-table pre { margin: 0; max-height: 110px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.review-note { margin: 0; font-size: 13px; }
.warning { color: var(--warn-text); }
.review-action { display: flex; align-items: end; gap: 10px; flex-wrap: wrap; }
.review-filters, .review-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.review-filters span { font-variant-numeric: tabular-nums; }
.review-tools { justify-content: space-between; font-size: 12px; color: var(--c-mid); }
.review-tools label { display: inline-flex; align-items: center; gap: 5px; }
.review-tools input { accent-color: var(--accent); }
@media (max-width: 650px) { .review-controls { grid-template-columns: 1fr; } }
</style>
