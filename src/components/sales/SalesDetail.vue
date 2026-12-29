<script setup lang="ts">
/**
 * Siparişler ekranının sağ tarafı: seçilen siparişin ya da terk edilen kaydın detayı.
 * Düzen ve ölçüler ürün / katalog detayıyla aynı: yapışkan başlık, altında kartlar.
 * Ekip iki karar verir: sipariş hangi teklifin sonucu, ve satış sayılsın mı.
 */
import { computed, ref, watch } from "vue";
import { couponKey, suggestMatches, type MatchQuote } from "../../salesMatching";
import type { MatchMethod, SalesAbandoned, SalesContact, SalesOrder } from "../../teamSales";
import { orderStatusLabel, salesState } from "../../teamSales";
import Icon from "../Icon.vue";
import SeoCard from "../SeoCard.vue";
import { STATE, abandonedTitle, dateTime, day, money, orderTitle, quantity, type SalesRow } from "./salesView";

const props = defineProps<{ row: SalesRow | null; quotes: MatchQuote[]; busy: boolean; contact: SalesContact | null }>();
const emit = defineEmits<{
  match: [order: number, quote: string, method: MatchMethod];
  unmatch: [order: number];
  count: [order: number, decision: boolean | null];
  openQuote: [quote: string];
  openContact: [contact: string];
  addContact: [row: SalesAbandoned];
  addOrderContact: [order: SalesOrder];
  handled: [key: string];
}>();
const order = computed(() => props.row?.type === "order" ? props.row.order : null);
const abandoned = computed(() => props.row?.type === "abandoned" ? props.row.abandoned : null);
const state = computed(() => order.value ? STATE[salesState(order.value)] : null);

const METHOD: Record<MatchMethod, string> = { coupon: "Kuponla", suggested: "Öneriden", manual: "Elle" };
const QUOTE_STATUS: Record<string, string> = { draft: "Taslak", sent: "Gönderildi", won: "Kazanıldı", lost: "Kaybedildi", expired: "Süresi doldu" };
const matched = computed(() => order.value?.quote_id ? props.quotes.find((quote) => quote.id === order.value!.quote_id) ?? null : null);
const suggestions = computed(() => {
  const o = order.value;
  if (!o || o.quote_id) return [];
  return suggestMatches({
    remote_id: o.remote_id, ordered_at: o.ordered_at, customer_name: o.customer_name, customer_email: o.customer_email,
    customer_phone: o.customer_phone, billing_name: o.billing_name, skus: o.team_order_items.map((item) => item.sku),
  }, props.quotes);
});
/** Elle eşleştirme: teklif numarası tire ve büyük/küçük harf farkı gözetmeden aranır. */
const manualNo = ref("");
const manualError = ref("");
watch(() => props.row?.key, () => { manualNo.value = ""; manualError.value = ""; });
function matchManually() {
  const key = couponKey(manualNo.value);
  const quote = key ? props.quotes.find((item) => couponKey(item.no) === key) : undefined;
  if (!order.value || !quote) { manualError.value = "Bu numarayla teklif bulunamadı."; return; }
  manualError.value = "";
  emit("match", order.value.remote_id, quote.id, "manual");
}
const quoteLine = (quote: MatchQuote) =>
  [quote.contact_company || quote.contact_name || "kişi seçilmedi", day(quote.date), QUOTE_STATUS[quote.status] ?? quote.status].filter(Boolean).join(" · ");

const PAYMENT: Record<string, string> = { success: "Ödeme alındı", in_transaction: "Ödeme sürüyor", failed: "Ödeme başarısız" };

/** Boş alanlar hiç çizilmez; müşteri kartı yalnızca dolu satırlardan oluşur. */
const customer = computed(() => {
  const o = order.value;
  if (!o) return [];
  return [
    ["Sipariş veren", o.customer_name], ["E-posta", o.customer_email], ["Telefon", o.customer_phone],
    ["Fatura adı", o.billing_name], ["Vergi numarası", o.billing_tax_no], ["Vergi dairesi", o.billing_tax_office],
    ["Fatura adresi", [o.billing_address, o.billing_zip].filter(Boolean).join(" · ")], ["Şehir", o.billing_city],
    ["Teslimat adresi", o.shipping_address && o.shipping_address !== o.billing_address ? o.shipping_address : ""],
    ["Üye grubu", o.member_group],
  ].filter(([, value]) => value);
});
const totals = computed(() => {
  const o = order.value;
  if (!o) return [];
  const row = (label: string, value: number | null, sign = "") => value ? [[label, sign + money(value, o.currency)]] : [];
  return [
    ...row("Ara toplam", o.amount), ...row("KDV", o.tax_amount), ...row("Kargo", o.shipping_amount),
    ...row("Kupon indirimi", o.coupon_discount, "−"), ...row("Promosyon indirimi", o.promotion_discount, "−"),
  ];
});
</script>

<template>
  <section class="detay om-scroll">
    <div v-if="order" class="ic">
      <header class="detail-header">
        <div class="prod-head">
          <div style="min-width: 0">
            <h1>{{ orderTitle(order) }}</h1>
            <div class="meta-line">
              <bl-badge v-if="state" size="small" :class="`tone-${state.tone}`">{{ state.label }}</bl-badge>
              <span>{{ orderStatusLabel(order.status) }}</span>
              <span class="sep">·</span>
              <span>{{ dateTime(order.ordered_at) }}</span>
              <span class="sep">·</span>
              <span class="ref">Ref {{ order.transaction_id || order.remote_id }}</span>
            </div>
          </div>
          <div class="total">
            <span class="total-value">{{ money(order.final_amount, order.currency) }}</span>
            <span class="total-sub">{{ order.payment_type || "ödeme türü yok" }}</span>
          </div>
        </div>
      </header>

      <SeoCard icon="cart" title="Sepet" :sub="`${order.item_count ?? order.team_order_items.length} kalem`" stack>
        <table v-if="order.team_order_items.length" class="lines">
          <thead><tr><th>Ürün</th><th>Stok kodu</th><th class="num">Adet</th><th class="num">Birim fiyat</th></tr></thead>
          <tbody>
            <tr v-for="(item, index) in order.team_order_items" :key="index">
              <td>{{ item.name || "—" }}</td>
              <td class="sku">{{ item.sku || "—" }}</td>
              <td class="num">{{ quantity(item.qty) }}</td>
              <td class="num">{{ money(item.unit_price, item.currency || order.currency) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else class="note">Bu siparişin ürün kalemleri alınamadı.</p>
        <dl class="totals">
          <template v-for="[label, value] in totals" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></template>
          <dt class="grand">Genel toplam</dt><dd class="grand">{{ money(order.final_amount, order.currency) }}</dd>
        </dl>
      </SeoCard>

      <SeoCard icon="fileEdit" title="Teklif eşleşmesi" stack
        :sub="order.quote_id ? 'Bu sipariş bir teklifin sonucu' : 'Her siparişin teklifi olmak zorunda değil; varsa buradan bağlanır'"
        :badge-label="order.quote_id ? 'Eşleşti' : suggestions.length ? `${suggestions.length} öneri` : undefined"
        :badge-style="order.quote_id ? { background: 'var(--badge-tamamlandi-bg)', color: 'var(--badge-tamamlandi-c)' } : { background: 'var(--badge-bekliyor-bg)', color: 'var(--badge-bekliyor-c)' }">
        <template v-if="order.quote_id">
          <div class="match">
            <div class="match-main">
              <span class="match-no">{{ matched?.no ?? "Teklif bulunamadı" }}</span>
              <span class="soft">{{ matched ? quoteLine(matched) : "Teklif silinmiş ya da bu cihazda henüz yüklenmemiş olabilir." }}</span>
            </div>
            <bl-badge v-if="order.match_method" size="small" class="tone-tamamlandi">{{ METHOD[order.match_method] }}</bl-badge>
            <bl-button v-if="matched" variant="secondary" kind="neutral" size="small" @bl-click="emit('openQuote', matched.id)">Teklifi aç</bl-button>
            <bl-button variant="tertiary" kind="neutral" size="small" :disabled="busy" @bl-click="emit('unmatch', order.remote_id)">Eşleşmeyi kaldır</bl-button>
          </div>
        </template>
        <template v-else>
          <div v-for="item in suggestions" :key="item.quote.id" class="match">
            <div class="match-main">
              <span class="match-no">{{ item.quote.no }}</span>
              <span class="soft">{{ quoteLine(item.quote) }}</span>
              <span class="soft">{{ item.reasons.join(" · ") }}</span>
            </div>
            <bl-badge size="small" :class="item.strength === 'strong' ? 'tone-uygun' : 'tone-bekliyor'">{{ item.strength === "strong" ? "Güçlü" : "Olası" }}</bl-badge>
            <bl-button variant="secondary" size="small" :disabled="busy" @bl-click="emit('match', order.remote_id, item.quote.id, 'suggested')">Eşleştir</bl-button>
          </div>
          <p v-if="!suggestions.length" class="note">
            Bu siparişle ilişkili bir teklif görünmüyor; müşteri teklif almadan doğrudan siteden sipariş vermiş olabilir.
            Bir teklifin sonucuysa numarasıyla eşleştirebilirsiniz.
          </p>
          <div class="manual">
            <bl-input class="manual-input" size="small" label="Teklif numarasıyla eşleştir" label-fixed placeholder="T-2026-…"
              :value="manualNo" :invalid-text="manualError || undefined" @bl-input="manualNo = $event.detail; manualError = ''" />
            <bl-button variant="secondary" kind="neutral" size="small" :disabled="busy || !manualNo.trim()" @bl-click="matchManually">Eşleştir</bl-button>
          </div>
          <p v-if="manualError" class="note warn" role="alert">{{ manualError }}</p>
        </template>
      </SeoCard>

      <SeoCard icon="users" title="Müşteri ve fatura" sub="Teklifle eşleştirme bu bilgilere dayanır" stack
        :badge-label="contact ? 'Kişilerde kayıtlı' : undefined"
        :badge-style="{ background: 'var(--badge-tamamlandi-bg)', color: 'var(--badge-tamamlandi-c)' }">
        <div class="match">
          <div class="match-main">
            <template v-if="contact">
              <span class="match-no">{{ contact.name }}<template v-if="contact.company"> · {{ contact.company }}</template></span>
              <span class="soft">Kişilerde kayıtlı. Siparişleri kartına kendiliğinden işlenir: boş alanlar dolar, aldığı ürünler ve sipariş notu eklenir.</span>
            </template>
            <template v-else>
              <span class="match-no">Kişilerde kayıtlı değil</span>
              <span class="soft">Satış sayılan siparişin müşterisi bir sonraki saatlik eşitlemede Kişiler'e kendiliğinden eklenir. Beklemeden eklemek için düğmeyi kullanın.</span>
            </template>
          </div>
          <bl-button v-if="contact" size="small" icon="external_link" @bl-click="emit('openContact', contact.id)">Kişi kartını aç</bl-button>
          <bl-button v-else variant="secondary" kind="neutral" size="small" icon="plus"
            :disabled="busy || !(order.customer_email || order.customer_phone)" @bl-click="emit('addOrderContact', order)">Kişilere ekle ve aç</bl-button>
        </div>
        <dl class="facts">
          <template v-for="[label, value] in customer" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></template>
        </dl>
      </SeoCard>

      <SeoCard icon="clipboardList" title="Ödeme ve durum">
        <dl class="facts">
          <dt>Ödeme türü</dt><dd>{{ order.payment_type || "—" }}</dd>
          <dt>Ödeme durumu</dt><dd>{{ PAYMENT[order.payment_status] ?? (order.payment_status || "—") }}</dd>
          <dt>Sipariş durumu</dt><dd>{{ orderStatusLabel(order.status) }}</dd>
          <dt>Satış sayımı</dt>
          <dd>
            {{ state?.label }}
            <span class="soft">— {{ order.counted === null ? "kurala göre; ödemesi başarılı ve onaylı siparişler satış sayılır" : "ekip kararı" }}</span>
          </dd>
        </dl>
        <div class="decide">
          <bl-button variant="secondary" kind="neutral" size="small" :disabled="busy || order.counted === true" @bl-click="emit('count', order.remote_id, true)">Satış say</bl-button>
          <bl-button variant="secondary" kind="neutral" size="small" :disabled="busy || order.counted === false" @bl-click="emit('count', order.remote_id, false)">Sayma</bl-button>
          <bl-button v-if="order.counted !== null" variant="tertiary" kind="neutral" size="small" :disabled="busy" @bl-click="emit('count', order.remote_id, null)">Kurala bırak</bl-button>
        </div>
      </SeoCard>
    </div>

    <div v-else-if="abandoned" class="ic">
      <header class="detail-header">
        <div class="prod-head">
          <div style="min-width: 0">
            <h1>{{ abandonedTitle(abandoned) }}</h1>
            <div class="meta-line">
              <bl-badge size="small" class="tone-bekliyor">{{ abandoned.kind === "order" ? "Terk edilen sipariş" : "Terk edilen sepet" }}</bl-badge>
              <span>{{ dateTime(abandoned.remote_updated_at ?? abandoned.started_at) }}</span>
              <span class="sep">·</span>
              <span>{{ abandoned.mail_sent ? "Hatırlatma e-postası gönderildi" : "Hatırlatma gönderilmedi" }}</span>
            </div>
          </div>
          <div class="total"><span class="total-value">{{ money(abandoned.amount, "TL") }}</span><span class="total-sub">sepet tutarı</span></div>
        </div>
      </header>

      <SeoCard icon="cart" title="Sepet" :sub="`${abandoned.items.length} kalem`">
        <table v-if="abandoned.items.length" class="lines">
          <thead><tr><th>Ürün</th><th>Stok kodu</th><th class="num">Adet</th></tr></thead>
          <tbody>
            <tr v-for="(item, index) in abandoned.items" :key="index">
              <td>{{ item.name || "—" }}</td><td class="sku">{{ item.sku || "—" }}</td><td class="num">{{ quantity(item.qty) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else class="note">Sepet içeriği IdeaSoft yanıtında gelmedi.</p>
      </SeoCard>

      <SeoCard icon="phone" title="Takip" stack
        :sub="abandoned.handled_at ? 'Bu kayıtla ilgilenildi' : 'Müşteriyi arayın; temas ve sonraki adım kişi kartında tutulur'"
        :badge-label="abandoned.handled_at ? 'İlgilenildi' : 'Aranacak'"
        :badge-style="abandoned.handled_at ? { background: 'var(--badge-tamamlandi-bg)', color: 'var(--badge-tamamlandi-c)' } : { background: 'var(--badge-bekliyor-bg)', color: 'var(--badge-bekliyor-c)' }">
        <div class="match">
          <div class="match-main">
            <template v-if="contact">
              <span class="match-no">{{ contact.name }}<template v-if="contact.company"> · {{ contact.company }}</template></span>
              <span class="soft">Kişilerde kayıtlı. Temas eklemek ve sonraki adım vermek için kartını açın.</span>
            </template>
            <template v-else>
              <span class="match-no">Kişilerde kayıtlı değil</span>
              <span class="soft">Eklerseniz ad, e-posta, telefon ve bıraktığı sepet kişi kartına yazılır; temas oradan eklenir.</span>
            </template>
          </div>
          <bl-button v-if="contact" size="small" icon="external_link" @bl-click="emit('openContact', contact.id)">Kişi kartını aç</bl-button>
          <bl-button v-else size="small" icon="plus" :disabled="busy || !(abandoned.customer_email || abandoned.customer_phone)"
            @bl-click="emit('addContact', abandoned)">Kişilere ekle ve aç</bl-button>
        </div>
        <div class="match">
          <div class="match-main">
            <span class="soft">{{ abandoned.handled_at ? `İlgilenildi · ${dateTime(abandoned.handled_at)}` : "Aradıktan sonra işaretleyin; kayıt Görevler listesinden düşer." }}</span>
          </div>
          <bl-button v-if="!abandoned.handled_at" variant="secondary" kind="neutral" size="small" icon="check" :disabled="busy"
            @bl-click="row && emit('handled', row.key)">İlgilenildi</bl-button>
        </div>
      </SeoCard>

      <SeoCard icon="users" title="İletişim">
        <dl class="facts">
          <dt>Ad</dt><dd>{{ abandoned.customer_name || "—" }}</dd>
          <dt>Telefon</dt><dd>{{ abandoned.customer_phone || "—" }}</dd>
          <dt>E-posta</dt><dd>{{ abandoned.customer_email || "—" }}</dd>
          <dt>İlk hareket</dt><dd>{{ dateTime(abandoned.started_at) }}</dd>
        </dl>
      </SeoCard>
    </div>

    <div v-else class="no-sel">
      <div class="no-sel-icon"><Icon name="cart" :size="30" :stroke-width="1.6" /></div>
      <div class="no-sel-title">Soldan bir kayıt seçin</div>
      <div class="no-sel-sub">Sepeti, müşteri ve fatura bilgilerini görmek için listeden bir siparişe ya da terk edilen kayda tıklayın.</div>
    </div>
  </section>
</template>

<style scoped>
.detay { flex: 1; overflow-y: auto; min-width: 0; background: var(--c-bg); }
.ic { max-width: 860px; margin: 0 auto; padding: 0 32px 48px; }
.detail-header {
  position: sticky;
  top: 0;
  z-index: 2;
  margin: 0 -12px 4px;
  padding: 20px 12px 12px;
  background: var(--c-bg);
  border-bottom: 1px solid var(--c-border);
}
.prod-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px; }
.prod-head > div:first-child { flex: 1 1 14rem; }
h1 {
  margin: 0;
  overflow-wrap: anywhere;
  font-size: var(--bl-font-size-xl);
  font-weight: var(--bl-font-weight-bold);
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--c-text);
}
.meta-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
}
.sep { color: var(--c-faint); }
.ref { overflow-wrap: anywhere; }
.total { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; }
.total-value { font-size: var(--bl-font-size-xl); font-weight: var(--bl-font-weight-bold); font-variant-numeric: tabular-nums; color: var(--c-text); }
.total-sub, .soft { font-size: var(--bl-font-size-s); color: var(--c-soft); }
.lines { width: 100%; border-collapse: collapse; font-size: var(--bl-font-size-s); }
.lines th {
  padding: 0 8px 8px 0;
  text-align: start;
  font-weight: var(--bl-font-weight-medium);
  color: var(--c-soft);
  border-bottom: 1px solid var(--c-border);
}
.lines td { padding: 8px 8px 8px 0; vertical-align: top; color: var(--c-text); border-bottom: 1px solid var(--c-border); overflow-wrap: anywhere; }
.lines .num { text-align: end; white-space: nowrap; font-variant-numeric: tabular-nums; padding-inline: 16px 0; }
.sku { color: var(--c-mid); }
.note { margin: 0; font-size: var(--bl-font-size-s); color: var(--c-mid); }
.note.warn { color: var(--red); }
.match { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
.match + .match { padding-top: 12px; border-top: 1px solid var(--c-border); }
.match-main { flex: 1 1 14rem; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.match-no { font-weight: var(--bl-font-weight-semibold); color: var(--c-text); overflow-wrap: anywhere; }
.manual { display: flex; align-items: flex-end; gap: 8px; padding-top: 12px; border-top: 1px solid var(--c-border); }
.manual-input { flex: 0 1 280px; min-width: 0; }
.decide { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.totals, .facts { display: grid; margin: 0; font-size: var(--bl-font-size-s); }
.totals { grid-template-columns: 1fr auto; gap: 6px 24px; justify-content: end; margin-inline-start: auto; width: min(100%, 320px); }
.totals dt { color: var(--c-mid); }
.totals dd { margin: 0; text-align: end; font-variant-numeric: tabular-nums; color: var(--c-text); }
.totals .grand { padding-top: 6px; border-top: 1px solid var(--c-border); font-weight: var(--bl-font-weight-bold); color: var(--c-text); }
.facts { grid-template-columns: minmax(110px, 180px) minmax(0, 1fr); gap: 8px 16px; }
.facts dt { color: var(--c-mid); }
.facts dd { margin: 0; color: var(--c-text); overflow-wrap: anywhere; }
.no-sel { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--c-faint); padding: 40px; }
.no-sel-icon {
  width: 64px;
  height: 64px;
  border-radius: var(--bl-border-radius-l);
  background: var(--c-panel);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 20px;
}
.no-sel-title { font-size: var(--bl-font-size-l); font-weight: var(--bl-font-weight-semibold); color: var(--c-soft); }
.no-sel-sub { font-size: var(--bl-font-size-m); margin-top: 8px; text-align: center; max-width: 360px; line-height: 1.55; }
</style>
