<script lang="ts">
/** Son gösterilen tablonun verisi; sayfa yeniden açıldığında bekleme ekranı yerine hemen çizilir. */
const memory: { current: { workspace: string; orders: unknown[]; catalog: unknown } | null } = { current: null };
</script>

<script setup lang="ts">
/**
 * Ürün kârlılığı — Search Console trafiği ile site siparişlerini ürün ürün yan yana koyar.
 * Kaynaklar: siparişler (Siparişler ekranıyla aynı önbellek), ortak katalog ve kayıtlı GSC analizi.
 */
import { computed, onMounted, ref, watch } from "vue";
import { teamWorkspace } from "../../teamConnection";
import { listSalesOrders, salesAutoSync, salesOffline, type SalesOrder } from "../../teamSales";
import { readCachedTeamCatalog, refreshTeamCatalog } from "../../teamCatalog";
import { productFacts, profitTable } from "../../dashboard";
import { useStore } from "../../store";
import ProfitView from "./ProfitView.vue";

type Catalog = NonNullable<Awaited<ReturnType<typeof readCachedTeamCatalog>>>;
const store = useStore();
const kept = memory.current?.workspace === teamWorkspace.value ? memory.current : null;
const orders = ref<SalesOrder[]>((kept?.orders ?? []) as SalesOrder[]);
const catalog = ref<Catalog | null>((kept?.catalog ?? null) as Catalog | null);
const loaded = ref(!!kept);
const error = ref("");
const offline = ref(false);
const now = ref(new Date());

async function load() {
  if (!teamWorkspace.value) return;
  const workspace = teamWorkspace.value;
  error.value = "";
  if (!store.opportunity) void store.loadOpportunityCache();
  const [sales, products] = await Promise.allSettled([
    listSalesOrders(1000), readCachedTeamCatalog().then((saved) => saved ?? refreshTeamCatalog()),
  ]);
  if (workspace !== teamWorkspace.value) return;
  if (sales.status === "fulfilled") orders.value = sales.value;
  else error.value = sales.reason instanceof Error ? sales.reason.message : String(sales.reason);
  if (products.status === "fulfilled" && products.value) catalog.value = products.value;
  offline.value = salesOffline.value;
  now.value = new Date();
  loaded.value = true;
  memory.current = { workspace, orders: orders.value, catalog: catalog.value };
}

const table = computed(() => {
  const report = store.opportunity;
  const complete = !!report?.product_traffic?.length;
  // Eski raporda yalnızca tıklama oranı fırsatı olan ürünlerin trafiği var; o kadarı gösterilir.
  const traffic = complete ? report!.product_traffic! : report?.opportunities ?? [];
  const products = catalog.value?.products ?? [];
  return profitTable(orders.value, productFacts(products), products, traffic, complete, report?.days ?? 90, now.value);
});
const analyzed = computed(() => {
  const at = store.opportunity?.analyzed_at;
  return at ? new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(at)) : "";
});

function open(sku: string) {
  const known = catalog.value?.products.some((product) => product.sku === sku);
  if (known) store.openQueueItem("products", sku);
  else store.toast("Bu ürün ortak katalogda yok; yalnızca sipariş kaydından biliniyor.", "info");
}

onMounted(() => void load());
watch(teamWorkspace, () => { loaded.value = false; orders.value = []; catalog.value = null; void load(); });
watch(() => salesAutoSync.value.finishedAt, () => void load());
</script>

<template>
  <div v-if="!loaded" class="bekle" role="status"><bl-spinner size="var(--bl-size-xl)" /> Ürün tablosu hazırlanıyor…</div>
  <div v-else-if="error && !orders.length" class="bekle">
    <bl-alert variant="warning" :description="error" />
    <bl-button size="small" variant="secondary" kind="neutral" icon="change" @bl-click="load">Yeniden dene</bl-button>
  </div>
  <ProfitView v-else :table="table" :analyzed="analyzed" :offline="offline" @open="open" @analyze="store.page = 'overview'" />
</template>

<style scoped>
.bekle { flex: 1; display: grid; place-content: center; justify-items: center; gap: 12px; padding: 32px; color: var(--c-mid); font-size: var(--bl-font-size-m); }
</style>
