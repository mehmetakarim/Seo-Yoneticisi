<script lang="ts">
/** Son gösterilen özetin verisi; sayfa yeniden açıldığında bekleme ekranı yerine hemen bu çizilir. */
const memory: { current: { workspace: string; orders: unknown[]; abandoned: unknown[]; quotes: unknown; facts: unknown; target: unknown } | null } = { current: null };
</script>

<script setup lang="ts">
/**
 * Yönetim Ekranı — uygulamanın açılış sayfası. Veriyi okur, `dashboard.ts` ile özetler,
 * `DashboardView`'a verir. Siparişler ekranıyla aynı önbelleği kullandığı için çevrimdışı da açılır.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { teamWorkspace } from "../../teamConnection";
import {
  listSalesAbandoned, listSalesOrders, loadMatchQuotes, readSalesTarget, salesAutoSync, salesOffline, saveSalesTarget,
  type SalesAbandoned, type SalesOrder, type SalesTarget,
} from "../../teamSales";
import { readCachedTeamCatalog, refreshTeamCatalog } from "../../teamCatalog";
import { teamQuoteCanEdit } from "../../teamQuotes";
import { productFacts, summarizeAbandoned, summarizePipeline, summarizeSales, type PipelineQuote, type ProductFacts } from "../../dashboard";
import { useStore } from "../../store";
import DashboardView from "./DashboardView.vue";

const store = useStore();
const kept = memory.current?.workspace === teamWorkspace.value ? memory.current : null;
const orders = ref<SalesOrder[]>((kept?.orders ?? []) as SalesOrder[]);
const abandoned = ref<SalesAbandoned[]>((kept?.abandoned ?? []) as SalesAbandoned[]);
const quotes = ref<PipelineQuote[] | null>((kept?.quotes ?? null) as PipelineQuote[] | null);
const facts = ref<Map<string, ProductFacts> | null>((kept?.facts ?? null) as Map<string, ProductFacts> | null);
const target = ref<SalesTarget>((kept?.target as SalesTarget | undefined) ?? { ready: true, monthly: null });
const loaded = ref(!!kept);
const error = ref("");
const offline = ref(false);
const saving = ref(false);
const now = ref(new Date());

async function load() {
  if (!teamWorkspace.value) return;
  const workspace = teamWorkspace.value;
  error.value = "";
  // Parçalar birbirinden bağımsız: biri okunamazsa diğerleri yine gösterilir.
  const [sales, carts, goal, catalog, pipeline] = await Promise.allSettled([
    listSalesOrders(1000), listSalesAbandoned(), readSalesTarget(),
    readCachedTeamCatalog().then((saved) => saved ?? refreshTeamCatalog()), loadMatchQuotes(),
  ]);
  if (workspace !== teamWorkspace.value) return;
  if (sales.status === "fulfilled") orders.value = sales.value;
  else error.value = sales.reason instanceof Error ? sales.reason.message : String(sales.reason);
  if (carts.status === "fulfilled") abandoned.value = carts.value;
  if (goal.status === "fulfilled") target.value = goal.value;
  // Geçici bir okuma hatası ekrandaki kârı ya da teklif hattını silmesin: eskisi kalır.
  if (catalog.status === "fulfilled" && catalog.value) facts.value = productFacts(catalog.value.products);
  if (pipeline.status === "fulfilled") quotes.value = [...pipeline.value.byId.entries()].map(([id, quote]) => ({
    id, status: quote.status, currency: quote.currency, grand_total: quote.grand_total,
    sent_at: quote.sent_at, created_at: quote.created_at, valid_until: quote.valid_until,
  }));
  offline.value = salesOffline.value;
  now.value = new Date();
  loaded.value = true;
  memory.current = { workspace, orders: orders.value, abandoned: abandoned.value, quotes: quotes.value, facts: facts.value, target: target.value };
}

const empty = new Map<string, ProductFacts>();
const summary = computed(() => summarizeSales(orders.value, facts.value ?? empty, now.value));
const pipeline = computed(() => quotes.value ? summarizePipeline(quotes.value, orders.value, now.value) : null);
const carts = computed(() => summarizeAbandoned(abandoned.value, now.value));
const lastSync = computed(() => {
  const latest = orders.value.reduce((max, order) => order.synced_at && order.synced_at > max ? order.synced_at : max, "");
  return latest ? new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(latest)) : "";
});

async function setTarget(value: number | null) {
  saving.value = true;
  try {
    await saveSalesTarget(value);
    target.value = { ready: true, monthly: value };
    store.toast(value ? "Aylık kâr hedefi kaydedildi." : "Aylık kâr hedefi kaldırıldı.", "ok");
    void readSalesTarget().then((saved) => { target.value = saved; }).catch(() => undefined);
  } catch (cause) {
    store.toast(cause instanceof Error ? cause.message : String(cause), "error");
  } finally {
    saving.value = false;
  }
}

let refresh: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  void load();
  refresh = setInterval(() => { if (!saving.value && document.visibilityState === "visible") void load(); }, 5 * 60_000);
});
onBeforeUnmount(() => clearInterval(refresh));
watch(teamWorkspace, () => { loaded.value = false; orders.value = []; abandoned.value = []; quotes.value = null; facts.value = null; void load(); });
watch(() => salesAutoSync.value.finishedAt, () => void load());
</script>

<template>
  <div v-if="!loaded" class="bekle" role="status"><bl-spinner size="var(--bl-size-xl)" /> Satış özeti hazırlanıyor…</div>
  <div v-else-if="error && !orders.length" class="bekle">
    <bl-alert variant="warning" :description="error" />
    <bl-button size="small" variant="secondary" kind="neutral" icon="change" @bl-click="load">Yeniden dene</bl-button>
  </div>
  <DashboardView v-else :summary="summary" :pipeline="pipeline" :abandoned="carts" :target="target" :can-edit="teamQuoteCanEdit && !offline"
    :saving="saving" :now="now" :costs-ready="facts !== null" :offline="offline" :last-sync="lastSync"
    @target="setTarget" @open="(page) => store.page = page" />
</template>

<style scoped>
.bekle { flex: 1; display: grid; place-content: center; justify-items: center; gap: 12px; padding: 32px; color: var(--c-mid); font-size: var(--bl-font-size-m); }
</style>
