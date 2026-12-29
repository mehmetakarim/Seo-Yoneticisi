<script setup lang="ts">
/**
 * Ürün kârlılık tablosunun görünümü: "hangi ürüne emek harcarsam kâr artar?"
 * Veriyi kendisi okumaz; `ProfitPage` hazır tabloyu verir (canlı bağlantı olmadan denenebilsin).
 */
import { computed, ref } from "vue";
import type { ProfitGroup, ProfitRow, ProfitTable } from "../../dashboard";
import Icon from "../Icon.vue";

const props = defineProps<{ table: ProfitTable; analyzed: string; offline: boolean }>();
const emit = defineEmits<{ open: [sku: string]; analyze: [] }>();

const GROUPS: { key: ProfitGroup; label: string; hint: string; action: string }[] = [
  { key: "winner", label: "Kazananlar", hint: "Çok tıklanıyor, satıyor, kârlı", action: "Stokta tutun, görünürlüğünü büyütün" },
  { key: "no_sales", label: "Tıklanıyor, satmıyor", hint: "Ziyaretçi geliyor ama almıyor", action: "Fiyatı, stoğu ve sayfayı kontrol edin" },
  { key: "hidden", label: "Gizli fırsat", hint: "Az görünüyor ama gelen alıyor", action: "Başlık ve açıklamayı güçlendirin" },
  { key: "low_profit", label: "Kâr bırakmıyor", hint: "Satıyor ama marjı düşük ya da zararda", action: "Fiyatı ya da tedarikçiyi gözden geçirin" },
  { key: "unknown", label: "Kârı bilinmiyor", hint: "Satıyor ama alış fiyatı yok", action: "IdeaSoft ürün kartına alış fiyatını girin" },
];
const META = Object.fromEntries(GROUPS.map((group) => [group.key, group])) as Record<ProfitGroup, (typeof GROUPS)[number] | undefined>;

const active = ref<ProfitGroup | "">("");
const search = ref("");
type SortKey = "name" | "impressions" | "clicks" | "qty" | "revenue" | "profit" | "margin";
const sort = ref<{ key: SortKey; desc: boolean }>({ key: "profit", desc: true });

const counts = computed(() => {
  const map = new Map<ProfitGroup, { count: number; profit: number }>();
  for (const row of props.table.rows) {
    const entry = map.get(row.group) ?? { count: 0, profit: 0 };
    entry.count++;
    entry.profit += row.profit ?? 0;
    map.set(row.group, entry);
  }
  return map;
});
const fold = (text: string) => text.toLocaleLowerCase("tr");
const rows = computed(() => {
  const terms = fold(search.value).trim().split(/\s+/).filter(Boolean);
  // Trafiği ve satışı olmayan ürünler varsayılan görünümde yer kaplamaz; aramayla bulunur.
  let list = props.table.rows.filter((row) => active.value ? row.group === active.value : terms.length ? true : row.group !== "other");
  if (terms.length) list = list.filter((row) => { const text = fold(`${row.name} ${row.sku} ${row.category}`); return terms.every((term) => text.includes(term)); });
  const { key, desc } = sort.value;
  const value = (row: ProfitRow) => key === "name" ? null : row[key];
  return [...list].sort((a, b) => {
    if (key === "name") return a.name.localeCompare(b.name, "tr") * (desc ? -1 : 1);
    const x = value(a), y = value(b);
    // Bilinmeyen değerler her iki yönde de sonda kalır.
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x - y) * (desc ? -1 : 1);
  });
});
const LIMIT = 200;
function sortBy(key: SortKey) {
  sort.value = sort.value.key === key ? { key, desc: !sort.value.desc } : { key, desc: key !== "name" };
}
const aria = (key: SortKey) => sort.value.key === key ? (sort.value.desc ? "descending" : "ascending") : "none";

const tl = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
const usd = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 });
const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "impressions", label: "Gösterim" }, { key: "clicks", label: "Tıklama" }, { key: "qty", label: "Satış" },
  { key: "revenue", label: "Gelir" }, { key: "profit", label: "Kâr (USD)" }, { key: "margin", label: "Marj" },
];
</script>

<template>
  <div class="karlilik om-scroll">
    <div class="duzen">
      <header class="baslik">
        <div>
          <h2>Hangi ürüne emek harcarsam kâr artar?</h2>
          <div class="ust-bilgi">
            <span><Icon name="chartLine" :size="14" aria-hidden="true" /> Search Console trafiği ile site siparişleri · son {{ table.days }} gün</span>
            <span v-if="analyzed"><Icon name="clock" :size="14" aria-hidden="true" /> Analiz {{ analyzed }}</span>
            <bl-badge v-if="offline" size="small" class="tone-tamamlandi">Çevrimdışı · Bu cihazdaki son kayıtlar</bl-badge>
          </div>
        </div>
      </header>

      <div v-if="!table.trafficComplete" class="uyari" role="status">
        <Icon name="info" :size="16" aria-hidden="true" />
        <span>Kayıtlı analiz bütün ürünlerin tıklamasını içermiyor; trafik sütunları ve "Tıklanıyor, satmıyor" grubu eksik görünür. Analizi yenileyince tamamlanır.</span>
        <bl-button size="small" variant="secondary" kind="neutral" icon="change" @bl-click="emit('analyze')">Analiz ekranına git</bl-button>
      </div>

      <div class="gruplar" role="group" aria-label="Gruba göre süz">
        <button v-for="group in GROUPS" :key="group.key" type="button" class="grup" :class="[`g-${group.key}`, { secili: active === group.key }]"
          :aria-pressed="active === group.key" @click="active = active === group.key ? '' : group.key">
          <span class="grup-ust"><span class="nokta" aria-hidden="true"></span>{{ group.label }}<b>{{ counts.get(group.key)?.count ?? 0 }}</b></span>
          <span class="grup-ipucu">{{ group.hint }}</span>
          <span class="grup-is">{{ group.action }}</span>
        </button>
      </div>

      <section class="kart">
        <header class="kart-bas">
          <bl-input class="ara" size="small" icon="search" placeholder="Ürün, stok kodu ya da kategori ara" :value="search" @bl-input="search = $event.detail" />
          <span>{{ rows.length }} ürün<template v-if="active"> · {{ META[active]?.label }}</template><template v-else-if="!search"> · trafiği ya da satışı olanlar</template>
            · çok tıklanan: {{ number.format(table.highClicks) }}+ tıklama</span>
        </header>
        <p v-if="!rows.length" class="bos">Bu görünümde ürün yok.</p>
        <div v-else class="tablo-sar om-scroll-x">
          <table class="tablo">
            <thead>
              <tr>
                <th :aria-sort="aria('name')"><button type="button" @click="sortBy('name')">Ürün</button></th>
                <th>Grup</th>
                <th v-for="column in COLUMNS" :key="column.key" class="sag" :aria-sort="aria(column.key)">
                  <button type="button" @click="sortBy(column.key)">{{ column.label }}<span v-if="sort.key === column.key" aria-hidden="true">{{ sort.desc ? " ↓" : " ↑" }}</span></button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows.slice(0, LIMIT)" :key="row.sku">
                <td class="urun">
                  <button type="button" class="ad" :title="`${row.name} · Ürünler ekranında aç`" @click="emit('open', row.sku)">{{ row.name }}</button>
                  <span class="alt">{{ row.sku }}<template v-if="row.category"> · {{ row.category }}</template></span>
                </td>
                <td><span v-if="META[row.group]" class="rozet" :class="`g-${row.group}`">{{ META[row.group]!.label }}</span><span v-else class="soluk">—</span></td>
                <td class="sag">{{ row.impressions === null ? "—" : number.format(row.impressions) }}</td>
                <td class="sag">{{ row.clicks === null ? "—" : number.format(row.clicks) }}</td>
                <td class="sag">{{ row.qty ? number.format(row.qty) : "—" }}</td>
                <td class="sag">{{ row.revenue ? tl.format(row.revenue) : "—" }}</td>
                <td class="sag" :class="{ eksi: row.profit !== null && row.profit < 0 }">{{ row.profit === null ? "—" : usd.format(row.profit) }}</td>
                <td class="sag" :class="{ eksi: row.margin !== null && row.margin < 0 }">{{ row.margin === null ? "—" : pct.format(row.margin) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="not">
          <template v-if="rows.length > LIMIT">İlk {{ LIMIT }} ürün gösteriliyor; aramayla daraltın. </template>
          Gelir KDV'sizdir. Kâr tahmindir: siparişle saklanan alış fiyatından hesaplanır, kargo, komisyon ve vade farkı dahil değildir.
          Tıklama ve gösterim Search Console'un son {{ table.days }} günüdür; satış aynı dönemin site siparişleridir.
        </p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.karlilik { flex: 1; min-height: 0; min-width: 0; overflow: auto; container: karlilik / inline-size; }
.duzen { max-width: 1450px; margin-inline: auto; padding: 24px clamp(16px, 2.4cqi, 32px) 32px; display: grid; gap: 16px; }
.baslik h2 { margin: 0; font-size: var(--bl-font-size-2xl); letter-spacing: -0.024em; line-height: 1.2; font-weight: var(--bl-font-weight-semibold); }
.ust-bilgi { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; margin-top: 8px; font-size: var(--bl-font-size-s); color: var(--c-mid); }
.ust-bilgi span { display: inline-flex; align-items: center; gap: 4px; }
.uyari { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; padding: 12px 16px; border: 1px solid var(--warn-border); border-radius: var(--bl-border-radius-l); background: var(--warn-bg); color: var(--warn-text); font-size: var(--bl-font-size-s); }
.uyari > span { flex: 1 1 320px; }
.g-winner { --grup: var(--badge-uygun-c); --grup-bg: var(--badge-uygun-bg); }
.g-no_sales { --grup: var(--badge-eksik-c); --grup-bg: var(--badge-eksik-bg); }
.g-hidden { --grup: var(--badge-bekliyor-c); --grup-bg: var(--badge-bekliyor-bg); }
.g-low_profit { --grup: var(--badge-hatali-c); --grup-bg: var(--badge-hatali-bg); }
.g-unknown { --grup: var(--c-mid); --grup-bg: var(--c-chip); }
.gruplar { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
.grup { display: grid; gap: 4px; padding: 12px 14px; text-align: left; border: 1px solid var(--c-border); border-top: 3px solid var(--grup); border-radius: var(--bl-border-radius-l); background: var(--c-card); color: var(--c-text); font: inherit; cursor: pointer; }
.grup:hover { background: var(--c-hover); }
.grup:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.grup.secili { background: var(--grup-bg); border-color: var(--grup); }
.grup-ust { display: flex; align-items: center; gap: 8px; font-size: var(--bl-font-size-m); font-weight: var(--bl-font-weight-semibold); }
.grup-ust b { margin-left: auto; font-size: var(--bl-font-size-l); font-variant-numeric: tabular-nums; color: var(--grup); }
.nokta { width: 8px; height: 8px; border-radius: 50%; background: var(--grup); }
.grup-ipucu { font-size: var(--bl-font-size-s); color: var(--c-mid); line-height: 1.4; }
.grup-is { font-size: var(--bl-font-size-s); color: var(--grup); line-height: 1.4; }
.kart { min-width: 0; border: 1px solid var(--c-border); border-radius: var(--bl-border-radius-l); background: var(--c-card); }
.kart-bas { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; padding: 10px 16px; border-bottom: 1px solid var(--c-border-soft); }
.kart-bas > span { font-size: var(--bl-font-size-s); color: var(--c-mid); }
.ara { flex: 0 1 340px; min-width: 220px; }
.bos { margin: 0; padding: 24px 16px; color: var(--c-mid); font-size: var(--bl-font-size-s); }
.tablo-sar { overflow-x: auto; }
.tablo { width: 100%; border-collapse: collapse; font-size: var(--bl-font-size-s); }
.tablo th { padding: 0; text-align: left; border-bottom: 1px solid var(--c-border-soft); white-space: nowrap; font-weight: var(--bl-font-weight-medium); color: var(--c-mid); }
.tablo th:nth-child(2) { padding: 8px 16px; }
.tablo th button { width: 100%; padding: 8px 16px; border: 0; background: transparent; color: inherit; font: inherit; text-align: inherit; cursor: pointer; }
.tablo th button:hover { color: var(--c-text); }
.tablo th button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.tablo th[aria-sort="ascending"], .tablo th[aria-sort="descending"] { color: var(--c-text); }
.tablo td { padding: 8px 16px; border-bottom: 1px solid var(--c-border-soft); vertical-align: middle; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tablo tbody tr:last-child td { border-bottom: 0; }
.tablo tbody tr:hover { background: var(--c-hover); }
.tablo .sag { text-align: right; }
.tablo .urun { width: 100%; max-width: 0; min-width: 240px; white-space: normal; }
.ad { display: block; max-width: 100%; padding: 0; border: 0; background: transparent; color: var(--c-text); font: inherit; font-weight: var(--bl-font-weight-medium); text-align: left; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ad:hover { color: var(--accent); text-decoration: underline; }
.ad:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.alt { display: block; margin-top: 2px; color: var(--c-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rozet { display: inline-block; padding: 2px 8px; border-radius: var(--bl-border-radius-pill); background: var(--grup-bg); color: var(--grup); font-size: var(--bl-font-size-xs); font-weight: var(--bl-font-weight-semibold); }
.soluk { color: var(--c-soft); }
.eksi { color: var(--red); }
.not { margin: 0; padding: 8px 16px; border-top: 1px solid var(--c-border-soft); font-size: var(--bl-font-size-s); line-height: 1.45; color: var(--c-mid); }
@container karlilik (max-width: 1000px) { .gruplar { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
