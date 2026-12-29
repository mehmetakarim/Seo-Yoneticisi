<script setup lang="ts">
/**
 * Siparişler — siteden gelen satışın uygulamadaki görünümü. Düzen Teklifler ve Kişiler ile
 * aynı: solda ortak liste paneli, sağda seçilen kaydın detayı.
 *
 * Satış siteden kapanıyor: teklif verilen müşteri günler sonra siteden sipariş geçiyor.
 * Bu ekran yalnızca OKUR ve eşitler; teklifle eşleştirme ve "satış say / sayma" kararı
 * sonraki adımın işi. Durum rozeti şimdiden kuralı gösteriyor ki rakamlar sürpriz olmasın.
 */
import { computed, onMounted, ref, watch } from "vue";
import { teamUser, teamWorkspace } from "../../teamConnection";
import {
  ORDER_STATUS, listSalesAbandoned, listSalesOrders, salesState, syncSales,
  type SalesAbandoned, type SalesOrder, type SalesState,
} from "../../teamSales";
import { useStore } from "../../store";
import Icon from "../Icon.vue";
import ListPanel, { type ListSort } from "../ListPanel.vue";
import SalesDetail from "./SalesDetail.vue";
import { STATE, abandonedTitle, day, money, orderTitle, type SalesRow, type SalesView } from "./salesView";

const store = useStore();
const panel = ref<{ focusSearch: () => void } | null>(null);
defineExpose({ focusSearch: () => panel.value?.focusSearch() });

const view = ref<string>("orders");
const stateFilter = ref<SalesState | "">("");
const search = ref("");
const selected = ref<string | null>(null);
const orders = ref<SalesOrder[]>([]);
const abandoned = ref<SalesAbandoned[]>([]);
const loading = ref(false);
const error = ref("");
const syncing = ref(false);
const progress = ref("");
const workspaceOpen = computed(() => !!(teamUser.value && teamWorkspace.value));

async function load() {
  if (!workspaceOpen.value) return;
  loading.value = true;
  error.value = "";
  try {
    [orders.value, abandoned.value] = await Promise.all([listSalesOrders(), listSalesAbandoned()]);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    loading.value = false;
  }
}

async function sync() {
  if (syncing.value) return;
  syncing.value = true;
  try {
    const result = await syncSales((text) => { progress.value = text; });
    await load();
    store.toast(`Eşitlendi: ${result.orders} sipariş, ${result.abandoned} terk edilen kayıt.` +
      (result.truncated ? " Kayıt çok fazla; kalanlar için yeniden eşitleyin." : ""), "ok");
    if (result.withoutItems) {
      store.toast(`${result.withoutItems} siparişin ürün kalemleri IdeaSoft yanıtında gelmedi.`, "error");
    }
    if (result.cartsWithoutItems) {
      store.toast(`${result.cartsWithoutItems} terk edilen kaydın sepet içeriği okunamadı.` +
        (result.cartItemKeys.length ? ` Kalem alanları: ${result.cartItemKeys.join(", ")}` : ""), "error");
    }
  } catch (cause) {
    store.toast(cause instanceof Error ? cause.message : String(cause), "error");
  } finally {
    syncing.value = false;
    progress.value = "";
  }
}

onMounted(load);
watch(teamWorkspace, () => { selected.value = null; void load(); });

const orderRows = computed<SalesRow[]>(() => orders.value.map((order) => ({
  key: `o:${order.remote_id}`, type: "order", date: order.ordered_at, total: order.final_amount, order,
})));
const abandonedRows = (kind: "order" | "cart"): SalesRow[] => abandoned.value.filter((row) => row.kind === kind).map((row) => ({
  key: `${kind}:${row.session_id}`, type: "abandoned", date: row.remote_updated_at ?? row.started_at, total: row.amount, abandoned: row,
}));
const leftOrders = computed(() => abandonedRows("order"));
const leftCarts = computed(() => abandonedRows("cart"));
const views = computed(() => [
  { key: "orders", label: "Siparişler", count: orders.value.length },
  { key: "abandoned_orders", label: "Terk edilen siparişler", count: leftOrders.value.length },
  { key: "abandoned_carts", label: "Terk edilen sepetler", count: leftCarts.value.length },
]);
const activeView = computed<SalesView>(() => view.value === "abandoned_orders" || view.value === "abandoned_carts" ? view.value : "orders");

const fold = (text: string) => text.toLocaleLowerCase("tr");
function haystack(row: SalesRow) {
  if (row.type === "order") {
    const o = row.order;
    return [o.customer_name, o.customer_email, o.customer_phone, o.billing_name, o.billing_tax_no, o.transaction_id,
      String(o.remote_id), ...o.team_order_items.flatMap((item) => [item.sku, item.name])];
  }
  const a = row.abandoned;
  return [a.customer_name, a.customer_email, ...a.items.flatMap((item) => [item.sku, item.name])];
}
const rows = computed(() => {
  let list = activeView.value === "orders" ? orderRows.value : activeView.value === "abandoned_orders" ? leftOrders.value : leftCarts.value;
  if (activeView.value === "orders" && stateFilter.value) {
    list = list.filter((row) => row.type === "order" && salesState(row.order) === stateFilter.value);
  }
  const terms = fold(search.value).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return list;
  return list.filter((row) => {
    const text = fold(haystack(row).join(" "));
    return terms.every((term) => text.includes(term));
  });
});
const current = computed(() => [...orderRows.value, ...leftOrders.value, ...leftCarts.value].find((row) => row.key === selected.value) ?? null);
watch(view, () => { selected.value = null; });

const stateCounts = computed(() => {
  const counts: Record<SalesState, number> = { sale: 0, pending: 0, excluded: 0 };
  for (const order of orders.value) counts[salesState(order)]++;
  return counts;
});
const ALL = "__all";
function pickState(event: Event) {
  const value = (event as CustomEvent<{ value?: string } | null>).detail?.value;
  stateFilter.value = value && value !== ALL ? value as SalesState : "";
}

const byDate = (a: string | null, b: string | null) => !a || !b ? (a ? -1 : b ? 1 : 0) : a.localeCompare(b);
const sorts: ListSort<SalesRow>[] = [
  { key: "newest", label: "Tarih: yeni → eski" },
  { key: "oldest", label: "Tarih: eski → yeni", compare: (a, b) => byDate(a.date, b.date) },
  { key: "total", label: "Tutar: yüksek → düşük", compare: (a, b) => (b.total ?? 0) - (a.total ?? 0) },
];
</script>

<template>
  <div class="split">
    <ListPanel
      ref="panel"
      v-model:filter="view"
      v-model:search="search"
      search-placeholder="Müşteri, firma, vergi no, ürün kodu ara"
      :sorts="sorts"
      sort-id="sales"
      :noun="activeView === 'orders' ? 'sipariş' : 'kayıt'"
      :items="rows"
      :item-key="(row) => row.key"
      :selected-key="selected"
      :filters="views"
      @select="(row) => selected = row.key"
    >
      <template #toolbar>
        <bl-button variant="secondary" kind="neutral" size="small" icon="change" :loading="syncing"
          :disabled="syncing || !workspaceOpen" title="Siparişleri ve terk edilen kayıtları IdeaSoft'tan alır"
          @bl-click="sync">Eşitle</bl-button>
      </template>

      <template v-if="activeView === 'orders'" #selects>
        <bl-select size="small" :value="stateFilter || ALL" label="Satış durumu" label-fixed @bl-select="pickState">
          <bl-select-option :value="ALL">Tüm siparişler</bl-select-option>
          <bl-select-option value="sale">Satış · {{ stateCounts.sale }}</bl-select-option>
          <bl-select-option value="pending">Onay bekliyor · {{ stateCounts.pending }}</bl-select-option>
          <bl-select-option value="excluded">Sayılmıyor · {{ stateCounts.excluded }}</bl-select-option>
        </bl-select>
      </template>

      <template v-if="activeView === 'orders' && stateCounts.pending" #info>
        <span>{{ stateCounts.pending }} onay bekliyor</span>
      </template>

      <template #summary>
        <p v-if="syncing && progress" class="durum" role="status"><bl-spinner size="var(--bl-size-m)" /> {{ progress }}</p>
        <bl-alert v-if="error" class="uyari" variant="warning" :description="error" />
      </template>

      <template #row="{ item: row }">
        <template v-if="row.type === 'order'">
          <div class="lp-name">{{ orderTitle(row.order) }}</div>
          <div class="lp-sub">
            <time v-if="day(row.date)" :datetime="row.date ?? ''" title="Sipariş tarihi">{{ day(row.date) }}</time>
            · {{ row.order.item_count ?? row.order.team_order_items.length }} kalem · {{ row.order.payment_type || "ödeme türü yok" }}
          </div>
          <div class="lp-badges">
            <bl-badge size="small" :class="`tone-${STATE[salesState(row.order)].tone}`">{{ STATE[salesState(row.order)].label }}</bl-badge>
            <bl-badge size="small">{{ ORDER_STATUS[row.order.status] ?? row.order.status }}</bl-badge>
            <bl-badge v-if="row.order.coupon_discount" size="small" class="tone-uygun">kuponlu</bl-badge>
          </div>
        </template>
        <template v-else>
          <div class="lp-name">{{ abandonedTitle(row.abandoned) }}</div>
          <div class="lp-sub">
            <time v-if="day(row.date)" :datetime="row.date ?? ''" title="Son hareket tarihi">{{ day(row.date) }}</time>
            · {{ row.abandoned.items.length }} kalem
          </div>
          <div class="lp-badges">
            <bl-badge size="small" :class="row.abandoned.mail_sent ? 'tone-tamamlandi' : 'tone-bekliyor'">
              {{ row.abandoned.mail_sent ? "hatırlatma gönderildi" : "hatırlatma gönderilmedi" }}
            </bl-badge>
          </div>
        </template>
      </template>

      <template #meta="{ item: row }">
        <span class="lp-stack">
          <span class="lp-name">{{ money(row.total, row.type === 'order' ? row.order.currency : 'TL') }}</span>
        </span>
      </template>

      <template #empty>
        <template v-if="!workspaceOpen">
          <Icon name="cart" :size="30" style="margin-bottom: 10px" />
          <div>Siparişler ekip çalışma alanında tutulur</div>
          <p class="e-alt">Önce Ekip ekranından çalışma alanını açın.</p>
        </template>
        <template v-else-if="loading"><bl-spinner size="var(--bl-size-l)" /></template>
        <template v-else-if="!error">
          <Icon name="cart" :size="30" style="margin-bottom: 10px" />
          <div>{{ search || stateFilter ? "Eşleşen kayıt yok" : activeView === "orders" ? "Henüz sipariş alınmadı" : "Bu türde kayıt yok" }}</div>
          <p v-if="!search && !stateFilter" class="e-alt">
            {{ activeView === "orders" ? "“Eşitle” ile son bir yılın siparişlerini IdeaSoft’tan alın." : "Son 60 günün terk edilen kayıtları “Eşitle” ile alınır." }}
          </p>
        </template>
      </template>
    </ListPanel>
    <SalesDetail :row="current" />
  </div>
</template>

<style scoped>
.split { flex: 1; display: flex; min-height: 0; }
.e-alt { margin: 8px 0 0; font: var(--bl-font-body-text-3); line-height: 1.5; }
.durum, .uyari { margin: 0 var(--bl-size-xs) var(--bl-size-2xs); }
.durum { display: flex; align-items: center; gap: var(--bl-size-2xs); font: var(--bl-font-body-text-3); color: var(--bl-color-neutral-dark); }
</style>
