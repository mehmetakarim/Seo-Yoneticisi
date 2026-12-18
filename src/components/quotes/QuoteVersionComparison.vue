<script setup lang="ts">
import { computed } from "vue";
import type { Quote } from "../../types";

const props = defineProps<{
  local: Quote;
  remote: Quote | null;
  expandedLines?: boolean;
}>();

const currencyFormat = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numberFormat = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 6 });
const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeZone: "UTC" });
const price = (value: number, currency: string) => Number.isFinite(value) ? `${currencyFormat.format(value)} ${currency}`.trim() : "—";
function date(text: string | null) {
  const value = new Date(`${text?.slice(0, 10) ?? ""}T00:00:00Z`);
  return Number.isFinite(value.getTime()) ? dateFormat.format(value) : "—";
}

const facts: { label: string; get: (quote: Quote) => string }[] = [
  { label: "Teklif numarası", get: (quote) => quote.no },
  { label: "Durum", get: (quote) => quote.status_label },
  { label: "Müşteri", get: (quote) => quote.contact_name },
  { label: "Para birimi", get: (quote) => quote.currency },
  { label: "Kur", get: (quote) => quote.fx_rate == null ? "—" : numberFormat.format(quote.fx_rate) },
  { label: "Kur tarihi", get: (quote) => date(quote.fx_date) },
  { label: "Geçerlilik", get: (quote) => date(quote.valid_until) },
  { label: "Teklif kaynağı", get: (quote) => quote.sales_context?.source ?? "" },
  { label: "Ürün segmenti", get: (quote) => quote.sales_context?.segment ?? "" },
  { label: "Kalem sayısı", get: (quote) => numberFormat.format(quote.items.length) },
  { label: "Genel toplam", get: (quote) => price(quote.grand_total, quote.currency) },
  { label: "Not", get: (quote) => quote.note },
];
const comparison = computed(() => facts.map(({ label, get }) => ({
  label, local: get(props.local) || "—", remote: props.remote ? get(props.remote) || "—" : null,
})));
const sides = computed(() => {
  const versions = [{ label: "Bu cihaz", quote: props.local }];
  if (props.remote) versions.push({ label: "Ortak sürüm", quote: props.remote });
  return versions;
});
</script>

<template>
  <div class="comparison-wrap">
    <bl-table class="dense comparison" aria-label="Teklif sürümleri karşılaştırması">
      <bl-table-header>
        <bl-table-row>
          <bl-table-header-cell>Alan</bl-table-header-cell>
          <bl-table-header-cell v-for="{ label, quote } in sides" :key="label" scope="col">
            {{ label }} <small v-if="quote.revision != null">Sürüm {{ quote.revision }}</small>
          </bl-table-header-cell>
        </bl-table-row>
      </bl-table-header>
      <bl-table-body>
        <bl-table-row v-for="row in comparison" :key="row.label" :class="{ changed: row.remote !== null && row.local !== row.remote }">
          <bl-table-cell class="row-head">{{ row.label }}</bl-table-cell>
          <bl-table-cell>{{ row.local }}</bl-table-cell>
          <bl-table-cell v-if="row.remote !== null">{{ row.remote }}</bl-table-cell>
        </bl-table-row>
      </bl-table-body>
    </bl-table>
  </div>
  <details v-if="sides.some(({ quote }) => quote.items.length)" class="line-details" :open="expandedLines">
    <summary>Teklif kalemleri</summary>
    <div class="line-sides">
      <section v-for="{ label, quote } in sides" :key="label">
        <h3>{{ label }}</h3>
        <ul v-if="quote.items.length">
          <li v-for="item in quote.items" :key="item.id">
            <strong>{{ item.name }}<span v-if="item.sku"> · {{ item.sku }}</span></strong>
            <span>{{ numberFormat.format(item.qty) }} × {{ price(item.unit_price, quote.currency) }} · KDV %{{ numberFormat.format(item.tax_rate) }}</span>
            <span v-if="item.cost != null"> · Maliyet {{ price(item.cost, quote.currency) }}</span>
          </li>
        </ul>
        <p v-else>Kalem yok.</p>
      </section>
    </div>
  </details>
</template>

<style scoped>
.line-details { padding: 8px 12px; border: 1px solid var(--c-border); border-radius: var(--bl-border-radius-l); color: var(--c-text); font-size: var(--bl-font-size-m); }
.line-details summary { cursor: pointer; }
.line-details summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: var(--bl-border-radius-xs); }
.line-sides { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 8px 16px; }
.line-sides h3 { margin: 12px 0 4px; font-size: var(--bl-font-size-s); }
.line-sides ul { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.line-sides li { padding: 4px 0; border-top: 1px solid var(--c-border-soft); overflow-wrap: anywhere; }
.line-sides li strong { display: block; }
.line-sides li span { color: var(--c-mid); font-size: var(--bl-font-size-s); }
@media (max-width: 520px) { .comparison :is(th, td) { padding: 8px; } }
</style>
