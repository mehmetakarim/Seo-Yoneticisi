<script lang="ts">
/**
 * Sayfa her açılışta yeniden kurulur; son gösterilen liste burada tutulur ki ekran boş açılıp
 * dönen simgeyle "yeniden yükleniyor" gibi görünmesin. Yeni veri arka planda gelip yerine oturur.
 */
const memory: { current: { workspace: string; orders: unknown[]; abandoned: unknown[]; quotes: unknown } | null } = { current: null };
</script>

<script setup lang="ts">
/**
 * Siparişler — siteden gelen satışın uygulamadaki görünümü. Düzen Teklifler ve Kişiler ile
 * aynı: solda ortak liste paneli, sağda seçilen kaydın detayı.
 *
 * Satış siteden kapanıyor: teklif verilen müşteri günler sonra siteden sipariş geçiyor.
 * Bu ekran yalnızca OKUR ve eşitler; teklifle eşleştirme ve "satış say / sayma" kararı
 * sonraki adımın işi. Durum rozeti şimdiden kuralı gösteriyor ki rakamlar sürpriz olmasın.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { teamUser, teamWorkspace } from "../../teamConnection";
import {
  countSalesOrder, listSalesAbandoned, listSalesOrders, loadMatchQuotes, markQuoteWon, matchCouponOrders,
  indexSalesContacts, matchSalesOrder, orderStatusLabel, salesAutoSync, salesOffline, salesState, syncSales,
  type MatchMethod, type MatchQuotes, type SalesAbandoned, type SalesOrder, type SalesState,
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
const kept = memory.current?.workspace === teamWorkspace.value ? memory.current : null;
const orders = ref<SalesOrder[]>((kept?.orders ?? []) as SalesOrder[]);
const abandoned = ref<SalesAbandoned[]>((kept?.abandoned ?? []) as SalesAbandoned[]);
const loading = ref(false);
const offline = ref(false);
const error = ref("");
const syncing = ref(false);
const progress = ref("");
const workspaceOpen = computed(() => !!(teamUser.value && teamWorkspace.value));
const quotes = ref<MatchQuotes>((kept?.quotes as MatchQuotes | undefined) ?? { list: [], byId: new Map(), contacts: [] });
const remember = () => { memory.current = { workspace: teamWorkspace.value, orders: orders.value, abandoned: abandoned.value, quotes: quotes.value }; };
const saving = ref(false);

/** Teklifler eşleştirme için ayrıca yüklenir; yüklenemezse sipariş listesi yine çalışır. */
async function loadQuotes() {
  if (!workspaceOpen.value) return;
  const workspace = teamWorkspace.value;
  try {
    const loaded = await loadMatchQuotes();
    if (workspace !== teamWorkspace.value) return;
    quotes.value = loaded;
    remember();
  } catch (cause) { console.warn(cause); }
}

async function decide(run: () => Promise<string | void>) {
  if (saving.value) return;
  saving.value = true;
  try {
    const message = await run();
    await load();
    if (message) store.toast(message, "ok");
  } catch (cause) {
    store.toast(cause instanceof Error ? cause.message : String(cause), "error");
  } finally {
    saving.value = false;
  }
}
const match = (id: number, quote: string, method: MatchMethod) => decide(async () => {
  await matchSalesOrder(id, quote, method);
  const order = orders.value.find((item) => item.remote_id === id);
  const won = order ? await markQuoteWon(quotes.value.byId.get(quote), order) : false;
  if (won) await loadQuotes();
  return won ? "Sipariş teklifle eşleşti; teklif kazanıldı olarak işaretlendi." : "Sipariş teklifle eşleşti.";
});
const unmatch = (id: number) => decide(async () => { await matchSalesOrder(id, null, null); return "Eşleşme kaldırıldı. Teklifin durumu değişmedi."; });
const count = (id: number, decision: boolean | null) => decide(() => countSalesOrder(id, decision));

// --- Terk edilen kaydın takibi: kişi kartı ve "ilgilenildi" işareti ---
function openContact(id: string) {
  store.page = "contacts";
  void store.openContact(id);
}
/** Kişilerde yoksa ekler; temas ve sonraki adım oradan yürür. */
async function addContact(row: SalesAbandoned) {
  if (saving.value) return;
  saving.value = true;
  try {
    const items = row.items.map((item) => item.name).filter(Boolean).slice(0, 3).join(", ");
    const id = await store.saveContact({
      id: null, name: row.customer_name || row.customer_email || row.customer_phone, company: "", email: row.customer_email,
      phone: row.customer_phone, channel: "site müşterisi",
      note: `Sitede ${row.kind === "order" ? "ödeme adımında" : "sepette"} bıraktı (${day(row.remote_updated_at ?? row.started_at)}): ` +
        `${items || "sepet içeriği bilinmiyor"} — ${money(row.amount, "TL")}`,
      nextStepAt: null, nextStepNote: "",
    });
    if (id === null) return;
    // Sepetteki ürünler kişinin "İlgilendiği ürünler" listesine de eklenir.
    for (const sku of [...new Set(row.items.map((item) => item.sku).filter(Boolean))].slice(0, 5)) {
      await store.linkContactProduct(id, sku);
    }
    await loadQuotes();
    store.page = "contacts";
  } finally {
    saving.value = false;
  }
}
/** Görevler'deki "Yapıldı" ile aynı kayıt: kayıt ilgilenildi olur ve bir daha görev olarak çıkmaz. */
async function markHandled(key: string) {
  if (saving.value) return;
  saving.value = true;
  try {
    if (!store.today) await store.loadToday();
    await store.completeQueueItem("cart", key);
    // Karar Supabase'e yazıldıktan sonra kaydın "ilgilenildi" bilgisi geri okunur.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await load();
  } finally {
    saving.value = false;
  }
}
/** Siparişin kişisi: eşitlemenin bağladığı kart, yoksa aynı e-posta ya da telefon. */
const findContact = computed(() => indexSalesContacts(quotes.value.contacts));
const contactOfOrder = (order: SalesOrder) => findContact.value(order.customer_email, order.customer_phone, order.contact_id);
const currentContact = computed(() => {
  const row = current.value;
  if (!row) return null;
  return row.type === "order" ? contactOfOrder(row.order)
    : findContact.value(row.abandoned.customer_email, row.abandoned.customer_phone);
});
/** Sipariş veren müşteriyi Kişiler'e ekler; kartın kalanını bir sonraki eşitleme siparişten tamamlar. */
async function addOrderContact(order: SalesOrder) {
  if (saving.value) return;
  saving.value = true;
  try {
    const corporate = /^\d{10}$/.test(order.billing_tax_no);
    const id = await store.saveContact({
      id: null, name: order.customer_name || order.billing_name || order.customer_email, company: corporate ? order.billing_name : "",
      email: order.customer_email, phone: order.customer_phone, channel: "site müşterisi",
      note: "", nextStepAt: null, nextStepNote: "",
    });
    if (id === null) return;
    for (const sku of [...new Set(order.team_order_items.map((item) => item.sku).filter(Boolean))].slice(0, 5)) {
      await store.linkContactProduct(id, sku);
    }
    await loadQuotes();
    store.page = "contacts";
  } finally {
    saving.value = false;
  }
}
const contactFilter = ref<"" | "known" | "unknown">("");
function pickContact(event: Event) {
  const value = (event as CustomEvent<{ value?: string } | null>).detail?.value;
  contactFilter.value = value === "known" || value === "unknown" ? value : "";
}

function openQuote(id: string) {
  store.page = "quotes";
  void store.openQuote(id);
}

async function load() {
  if (!workspaceOpen.value) return;
  loading.value = true;
  error.value = "";
  try {
    const workspace = teamWorkspace.value;
    const [nextOrders, nextAbandoned] = await Promise.all([listSalesOrders(), listSalesAbandoned()]);
    if (workspace !== teamWorkspace.value) return;
    orders.value = nextOrders;
    abandoned.value = nextAbandoned;
    offline.value = salesOffline.value;
    remember();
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
    await Promise.all([load(), loadQuotes()]);
    const coupons = await matchCouponOrders(orders.value, quotes.value, (text) => { progress.value = text; })
      .catch((cause) => { store.toast(`Kupon eşleştirmesi yapılamadı: ${cause instanceof Error ? cause.message : String(cause)}`, "error"); return 0; });
    if (coupons) {
      await Promise.all([load(), loadQuotes()]);
      store.toast(`${coupons} sipariş kupon koduyla teklifine eşleşti.`, "ok");
    }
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

// Siparişleri sunucudaki zamanlanmış toplayıcı alır; ekran açıkken liste kendiliğinden yenilenir.
let refresh: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  void load();
  void loadQuotes();
  refresh = setInterval(() => { if (!syncing.value && !saving.value && document.visibilityState === "visible") void load(); }, 5 * 60_000);
});
onBeforeUnmount(() => clearInterval(refresh));
const lastSync = computed(() => {
  const latest = orders.value.reduce((max, order) => order.synced_at && order.synced_at > max ? order.synced_at : max, "");
  return latest ? new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(latest)) : "";
});
watch(teamWorkspace, () => { selected.value = null; orders.value = []; abandoned.value = []; void load(); void loadQuotes(); });
// Arka plandaki kendiliğinden eşitleme bitince liste yenilensin.
watch(() => salesAutoSync.value.finishedAt, () => { if (!syncing.value && !saving.value) void load(); });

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
  if (activeView.value === "orders" && contactFilter.value) {
    const known = contactFilter.value === "known";
    list = list.filter((row) => row.type === "order" && !!contactOfOrder(row.order) === known);
  }
  const terms = fold(search.value).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return list;
  return list.filter((row) => {
    const text = fold(haystack(row).join(" "));
    return terms.every((term) => text.includes(term));
  });
});
// Görevler'den gelen odak: terk edilen kayıt kendi sekmesinde seçili açılır.
watch(() => [store.focus, leftOrders.value.length + leftCarts.value.length] as const, ([focus]) => {
  if (focus?.page !== "sales") return;
  // Alış fiyatı işi: o ürünün geçtiği siparişler listelenir.
  if (focus.id.startsWith("sku:")) {
    view.value = "orders";
    stateFilter.value = "";
    contactFilter.value = "";
    search.value = focus.id.slice(4);
    store.focus = null;
    return;
  }
  const row = [...leftOrders.value, ...leftCarts.value].find((item) => item.key === focus.id);
  if (!row) return;
  view.value = focus.id.startsWith("order:") ? "abandoned_orders" : "abandoned_carts";
  search.value = "";
  queueMicrotask(() => { selected.value = row.key; });
  store.focus = null;
}, { immediate: true });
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
        <bl-button variant="tertiary" kind="neutral" size="small" icon="change" :loading="syncing || salesAutoSync.running"
          :disabled="syncing || salesAutoSync.running || !workspaceOpen || offline"
          title="Uygulama açıkken siparişler en geç saatte bir kendiliğinden alınır. Beklemeden şimdi almak için kullanın."
          @bl-click="sync">Şimdi al</bl-button>
      </template>

      <template v-if="activeView === 'orders'" #selects>
        <bl-select size="small" :value="stateFilter || ALL" label="Satış durumu" label-fixed @bl-select="pickState">
          <bl-select-option :value="ALL">Tüm siparişler</bl-select-option>
          <bl-select-option value="sale">Satış · {{ stateCounts.sale }}</bl-select-option>
          <bl-select-option value="pending">Onay bekliyor · {{ stateCounts.pending }}</bl-select-option>
          <bl-select-option value="excluded">Sayılmıyor · {{ stateCounts.excluded }}</bl-select-option>
        </bl-select>
        <bl-select size="small" :value="contactFilter || ALL" label="Kişi" label-fixed @bl-select="pickContact">
          <bl-select-option :value="ALL">Tüm müşteriler</bl-select-option>
          <bl-select-option value="known">Kişilerde kayıtlı</bl-select-option>
          <bl-select-option value="unknown">Kişilerde yok</bl-select-option>
        </bl-select>
      </template>

      <template v-if="activeView === 'orders' && stateCounts.pending" #info>
        <span>{{ stateCounts.pending }} onay bekliyor</span>
      </template>

      <template #summary>
        <p v-if="syncing && progress" class="durum" role="status"><bl-spinner size="var(--bl-size-m)" /> {{ progress }}</p>
        <p v-else-if="salesAutoSync.running" class="durum" role="status"><bl-spinner size="var(--bl-size-m)" /> Yeni siparişler kendiliğinden alınıyor…</p>
        <bl-alert v-if="error" class="uyari" variant="warning" :description="error" />
        <div v-else-if="offline || lastSync" class="durum">
          <bl-badge v-if="offline" size="small" class="tone-tamamlandi">Çevrimdışı · Bu cihazdaki son kayıtlar</bl-badge>
          <span v-if="lastSync">Son eşitleme {{ lastSync }}</span>
        </div>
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
            <bl-badge size="small">{{ orderStatusLabel(row.order.status) }}</bl-badge>
            <bl-badge v-if="contactOfOrder(row.order)" size="small" class="tone-tamamlandi">kişilerde kayıtlı</bl-badge>
            <bl-badge v-if="row.order.quote_id" size="small" class="tone-uygun">teklifle eşleşti</bl-badge>
            <bl-badge v-else-if="row.order.coupon_discount" size="small" class="tone-bekliyor">kuponlu</bl-badge>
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
          <div>{{ search || stateFilter || contactFilter ? "Eşleşen kayıt yok" : activeView === "orders" ? "Henüz sipariş alınmadı" : "Bu türde kayıt yok" }}</div>
          <p v-if="!search && !stateFilter" class="e-alt">
            {{ activeView === "orders" ? "“Eşitle” ile son bir yılın siparişlerini IdeaSoft’tan alın." : "Son 60 günün terk edilen kayıtları “Eşitle” ile alınır." }}
          </p>
        </template>
      </template>
    </ListPanel>
    <SalesDetail :row="current" :quotes="quotes.list" :busy="saving" @match="match" @unmatch="unmatch" @count="count" @open-quote="openQuote"
      :contact="currentContact" @open-contact="openContact" @add-contact="addContact" @handled="markHandled"
      @add-order-contact="addOrderContact" />
  </div>
</template>

<style scoped>
.split { flex: 1; display: flex; min-height: 0; }
.e-alt { margin: 8px 0 0; font: var(--bl-font-body-text-3); line-height: 1.5; }
.durum, .uyari { margin: 0 var(--bl-size-xs) var(--bl-size-2xs); }
.durum { display: flex; align-items: center; gap: var(--bl-size-2xs); font: var(--bl-font-body-text-3); color: var(--bl-color-neutral-dark); }
</style>
