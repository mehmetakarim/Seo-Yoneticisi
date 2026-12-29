<script setup lang="ts">
/**
 * Kişi kartı (Faz C) — kimlik, sonraki adım ve temas geçmişi.
 *
 * 🔑 Ekranın kalbi **sonraki adım**: yol haritasının deyimiyle "CRM'in %80'i". Tarih
 * verildiği gün kişi Bugün kuyruğunda çıkıyor, dönüş yapılınca temizleniyor.
 *
 * ⚠️ Temas ekleme formu **randevuyu da aynı adımda** alıyor ("aradım, iki hafta sonra
 * tekrar"). İkiye bölünseydi kullanıcı ikincisini unutur, kişi sessizce düşerdi.
 */
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { useStore } from "../../store";
import { api } from "../../api";
import { canEditNewSalesProfile, contactSync, teamContactConflictHistory, teamContactProgress, teamContactSource, type TeamContactConflictArchive } from "../../teamContacts";
import { teamAccessIssue, teamProject, teamUser, teamWorkspace } from "../../teamConnection";
import { customerTypes, type CustomerType, paymentPreferences, type PaymentPreference } from "../../kobidestekSales";
import { searchTeamCatalog } from "../../teamCatalog";
import type { CatalogMatch, Contact, Quote } from "../../types";
import Icon from "../Icon.vue";
import ContactConflictModal from "./ContactConflictModal.vue";

const store = useStore();

const KANALLAR = ["", "mail", "telefon", "instagram", "fuar", "referans", "site müşterisi", "diğer"];
/** bl-select boş değeri seçili gösteremediği için "kanal yok" seçeneğinin değeri. */
const NONE = "__none";
const TEMAS_TURLERI = [
  { key: "call", label: "Telefon" },
  { key: "email", label: "E-posta" },
  { key: "meeting", label: "Görüşme" },
  { key: "note", label: "Not" },
];
const TEMAS_ETIKET: Record<string, string> = {
  call: "Telefon",
  email: "E-posta",
  meeting: "Görüşme",
  note: "Not",
  followup_done: "Dönüş yapıldı",
  quote_sent: "Teklif gönderildi",
  quote_won: "Teklif kazanıldı",
  quote_lost: "Teklif kaybedildi",
};

/** Düzenleme kopyası — kullanıcı kaydetmeden store'daki kayıt değişmesin. */
const f = ref(bos());

/**
 * Temas formu.
 *
 * 🔴 **Tanım aşağıdaki `watch`tan ÖNCE olmak ZORUNDA.** `immediate: true` olan izleyici
 * kurulum sırasında hemen çalışıp bu değişkene yazıyor; aşağıda kalsaydı geçici ölüm
 * bölgesine (TDZ) düşer ve *"Cannot access 'temas' before initialization"* ile **tüm ekran
 * boş açılırdı**. Saha hatası, 2026-08-10 — bkz. brain.md.
 */
const temas = ref({ kind: "call", note: "", nextStepAt: "", nextStepNote: "" });
const savingEvent = ref(false);
const savingAction = ref(false);
function bos() {
  return {
    name: "",
    company: "",
    email: "",
    phone: "",
    channel: "",
    note: "",
    nextStepAt: "",
    nextStepNote: "",
    profile: { first_name: "", last_name: "", address: "", country_code: "", postal_code: "", customer_types: [] as CustomerType[],
      payment_preference: "" as PaymentPreference | "" },
  };
}

function contactForm(c: Contact | null | undefined) {
  return c ? {
    name: c.name, company: c.company, email: c.email, phone: c.phone, channel: c.channel,
    note: c.note, nextStepAt: c.next_step_at?.slice(0, 10) ?? "", nextStepNote: c.next_step_note,
    profile: { ...bos().profile, ...c.sales_profile },
  } : bos();
}

watch(() => store.contact, (current, previous) => {
  const next = contactForm(current);
  if (current?.id !== previous?.id || JSON.stringify(next) !== JSON.stringify(contactForm(previous))) f.value = next;
}, { immediate: true });
watch(() => store.contact?.id, () => {
  temas.value = { kind: "call", note: "", nextStepAt: "", nextStepNote: "" };
});

const yeni = computed(() => !store.contact);
const newSalesProfileAvailable = ref(false);
watch([yeni, teamProject, teamUser, teamWorkspace, teamAccessIssue], async ([isNew, , user, workspace, issue], _, onCleanup) => {
  newSalesProfileAvailable.value = false;
  if (!isNew || !user || !workspace || issue) return;
  let current = true;
  onCleanup(() => { current = false; });
  const available = await canEditNewSalesProfile().catch(() => false);
  if (current) newSalesProfileAvailable.value = available;
}, { immediate: true });
const showSalesProfile = computed(() => store.contact?.sales_profile !== undefined || (yeni.value && newSalesProfileAvailable.value));
const kaydedilebilir = computed(() => f.value.name.trim().length > 0);
const savingContact = ref(false);
const hasConflict = ref(false);
const contactHistory = shallowRef<TeamContactConflictArchive[]>([]);
const conflictModal = ref<"review" | "history" | null>(null);
const contactHeading = ref<HTMLHeadingElement | null>(null);
const historyButton = ref<HTMLButtonElement | null>(null);
let conflictTrigger: HTMLElement | null = null;
const writing = computed(() => savingContact.value || savingEvent.value || savingAction.value);
const editBlocked = computed(() => writing.value || hasConflict.value);
const sharedContactId = computed(() => typeof store.contact?.id === "string" ? store.contact.id : undefined);

watch([sharedContactId, teamProject, teamUser, teamWorkspace, teamAccessIssue], ([id, , , , issue]) => {
  conflictModal.value = null;
  conflictTrigger = null;
  contactHistory.value = [];
  if (id && !issue) void loadContactHistory(id);
}, { immediate: true });

watch([() => store.contact, () => contactSync.value.conflicts, teamProject, teamUser, teamWorkspace, teamAccessIssue], async ([person, , , , , issue], previous, onCleanup) => {
  const id = person?.id;
  if (typeof id !== "string" || issue) {
    hasConflict.value = false;
    return;
  }
  if (previous[0]?.id !== id) hasConflict.value = false;
  let current = true;
  onCleanup(() => { current = false; });
  const progress = await teamContactProgress(id).catch(() => "synced");
  if (current && store.contact === person) hasConflict.value = progress === "conflict";
}, { immediate: true });

async function loadContactHistory(id: string) {
  const source = teamContactSource();
  const history = await teamContactConflictHistory(id).catch(() => null);
  if (history && sharedContactId.value === id && teamContactSource() === source) contactHistory.value = history;
}

function showConflictModal(mode: "review" | "history", event: Event) {
  if (!sharedContactId.value || writing.value || teamAccessIssue.value) return;
  conflictTrigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  conflictModal.value = mode;
}

async function closeConflictModal() {
  conflictModal.value = null;
  const trigger = conflictTrigger;
  conflictTrigger = null;
  await nextTick();
  if (trigger?.isConnected) trigger.focus();
}

async function contactResolved(remote: Contact) {
  const id = sharedContactId.value;
  if (!id || remote.id !== id) return;
  const source = teamContactSource();
  conflictModal.value = null;
  conflictTrigger = null;
  hasConflict.value = false;
  await Promise.all([store.refreshResolvedContact(remote), loadContactHistory(id)]);
  if (sharedContactId.value === id && teamContactSource() === source) {
    await nextTick();
    (historyButton.value ?? contactHeading.value)?.focus({ preventScroll: true });
  }
}

function canRefreshContact() {
  return !writing.value && JSON.stringify(f.value) === JSON.stringify(contactForm(store.contact));
}
defineExpose({ canRefreshContact });

async function kaydet() {
  if (!kaydedilebilir.value || editBlocked.value) return;
  savingContact.value = true;
  try {
    await store.saveContact({
    id: store.contact?.id ?? null,
    revision: store.contact?.revision,
    name: f.value.name,
    company: f.value.company,
    email: f.value.email,
    phone: f.value.phone,
    channel: f.value.channel,
    note: f.value.note,
    nextStepAt: f.value.nextStepAt || null,
    nextStepNote: f.value.nextStepNote,
    sales_profile: showSalesProfile.value
      ? { ...f.value.profile, payment_preference: f.value.profile.payment_preference || undefined } : undefined,
    });
  } finally {
    savingContact.value = false;
  }
}

// --- İlgi etiketleri (Faz C2) ---
// ⚠️ Sabit liste yok: bir mağazanın etiketleri ("sunucu") diğerininkine benzemez. Öneriler
// kullanıcının kendi verisinden geliyor, yenisini yazmak engellenmiyor.
const yeniEtiket = ref("");
const etiketOnerileri = computed(() =>
  store.contactTags.filter((t) => !(store.contact?.tags ?? []).includes(t)).slice(0, 8),
);

async function changeContact(write: () => Promise<boolean>) {
  if (editBlocked.value) return false;
  savingAction.value = true;
  try {
    return await write();
  } finally {
    savingAction.value = false;
  }
}

async function etiketEkle(t: string) {
  const c = store.contact;
  const ad = t.trim();
  if (!c || !ad || c.tags.includes(ad)) return;
  const input = yeniEtiket.value;
  const saved = await changeContact(() => store.setContactTags(c.id, [...c.tags, ad]));
  if (saved && store.contact?.id === c.id && yeniEtiket.value === input && input.trim() === ad) yeniEtiket.value = "";
}

async function etiketCikar(t: string) {
  const c = store.contact;
  if (!c) return;
  await changeContact(() => store.setContactTags(c.id, c.tags.filter((x) => x !== t)));
}

const urunArama = ref("");
const urunSonuc = ref<CatalogMatch[]>([]);
const urunHatasi = ref("");
const arananUrunAdlari = ref(new Map<string, string>());
const bagliUrunAdlari = computed(() => new Map([
  ...store.allRows.map(({ sku, name }) => [sku, name] as const),
  ...arananUrunAdlari.value,
]));
/** Kişinin teklifleri (Faz T2) — ürün bağıyla aynı fikir: tek kaynaktan sorgu. */
const teklifler = ref<Quote[]>([]);
let urunZaman: ReturnType<typeof setTimeout> | null = null;
let aramaSayaci = 0;
onBeforeUnmount(() => {
  aramaSayaci++;
  if (urunZaman) clearTimeout(urunZaman);
});

function urunAra(v: string) {
  urunArama.value = v;
  urunSonuc.value = [];
  urunHatasi.value = "";
  const arama = ++aramaSayaci;
  if (urunZaman) clearTimeout(urunZaman);
  const id = store.contact?.id;
  if (id == null || v.trim().length < 3) return;
  const source = teamContactSource();
  const guncel = () => arama === aramaSayaci && store.contact?.id === id && source === teamContactSource();
  urunZaman = setTimeout(async () => {
    try {
      const results = typeof id === "string" ? await searchTeamCatalog(v) : await api.searchLiveProducts(v);
      if (!guncel()) return;
      const linked = new Set(store.contactProducts.map(({ sku }) => sku));
      urunSonuc.value = results.filter(({ sku }) => sku && !linked.has(sku));
      for (const { sku, name } of results) arananUrunAdlari.value.set(sku, name);
    } catch (error) {
      if (guncel()) urunHatasi.value = error instanceof Error ? error.message : "Ürünler alınamadı. Tekrar deneyin.";
    }
  }, 220);
}

watch(
  () => store.contact?.id,
  async (id, _previous, onCleanup) => {
    urunAra("");
    yeniEtiket.value = "";
    teklifler.value = [];
    if (id == null) return;
    let current = true;
    onCleanup(() => { current = false; });
    const result = await api.quotesOfContact(id).catch(() => []);
    if (current) teklifler.value = result;
  },
  { immediate: true },
);

const paraB = (v: number, c: string) =>
  new Intl.NumberFormat("tr-TR", { style: "currency", currency: c, maximumFractionDigits: 0 })
    .format(v);

function teklifAc(id: Quote["id"]) {
  store.page = "quotes";
  void store.openQuote(id);
}

async function urunBagla(m: CatalogMatch) {
  const c = store.contact;
  if (!c) return;
  const term = urunArama.value;
  const saved = await changeContact(() => store.linkContactProduct(c.id, m.sku));
  if (saved && store.contact?.id === c.id && term === urunArama.value) urunAra("");
}

function urunBaginiKaldir(sku: string) {
  const c = store.contact;
  if (c) void changeContact(() => store.unlinkContactProduct(c.id, sku));
}

function arsivDurumunuDegistir() {
  const c = store.contact;
  if (c) void changeContact(() => store.archiveContact(c.id, !c.archived));
}

async function temasEkle() {
  const c = store.contact;
  if (!c || editBlocked.value) return;
  const { kind, note, nextStepAt, nextStepNote } = temas.value;
  savingEvent.value = true;
  try {
    const saved = await store.addContactEvent(c.id, kind, note, nextStepAt || null, nextStepNote || null);
    if (saved && store.contact?.id === c.id && temas.value.kind === kind && temas.value.note === note
      && temas.value.nextStepAt === nextStepAt && temas.value.nextStepNote === nextStepNote) {
      temas.value = { kind: "call", note: "", nextStepAt: "", nextStepNote: "" };
    }
  } finally {
    savingEvent.value = false;
  }
}

const tarih = (s: string) => s.slice(0, 10).split("-").reverse().join(".");

function toggleCustomerType(kind: keyof typeof customerTypes, checked: boolean) {
  const types = f.value.profile.customer_types.filter((item) => item !== kind);
  f.value.profile.customer_types = checked ? [...types, kind] : types;
}

/** bl-tag tıklanınca kendi seçimini çevirir; gerçek durum bileşenin kendi verisidir. */
function pickKind(event: Event, kind: typeof temas.value.kind) {
  temas.value.kind = kind;
  const tag = event.currentTarget as HTMLElement & { selected: boolean };
  queueMicrotask(() => { tag.selected = temas.value.kind === kind; });
}
function useSuggestion(event: Event, tag: string) {
  (event.currentTarget as HTMLElement & { selected: boolean }).selected = false;
  void etiketEkle(tag);
}
</script>

<template>
  <section class="card om-scroll">
    <div class="head">
      <h2 ref="contactHeading" tabindex="-1">{{ yeni ? "Yeni kişi" : store.contact?.name }}</h2>
      <div class="head-btns">
        <bl-button v-if="store.contact" variant="secondary" kind="neutral" :disabled="editBlocked" @bl-click="arsivDurumunuDegistir">{{ store.contact.archived ? "Arşivden çıkar" : "Arşivle" }}</bl-button>
        <bl-button :disabled="!kaydedilebilir || editBlocked" @bl-click="kaydet">Kaydet</bl-button>
      </div>
    </div>
    <div v-if="hasConflict || contactHistory.length" class="conflict-actions">
      <div v-if="hasConflict" class="contact-conflict">
        <p role="status">Kişi kaydında eşitleme çakışması var. Bu cihazdaki düzenlemeler eşitleme kuyruğunda.</p>
        <bl-button variant="secondary" kind="neutral" :disabled="writing" @bl-click="showConflictModal('review', $event)">Eşitleme çakışmasını incele</bl-button>
      </div>
      <bl-button v-if="contactHistory.length" ref="historyButton" variant="secondary" kind="neutral" icon="clock" :disabled="writing" @bl-click="showConflictModal('history', $event)">Saklanan düzenlemeler</bl-button>
    </div>

    <!-- ⚠️ Arşiv SİLME değil: geçmiş temaslar bir kayıt, kişi listeden çıksa da kalmalı. -->
    <p v-if="store.contact?.archived" class="hint">
      Bu kişi arşivde: listede soluk görünüyor ve Görevler listesine iş düşürmüyor. Temas geçmişi
      olduğu gibi duruyor.
    </p>

    <div class="cc-layout" :class="{ single: !store.contact }">
      <div class="cc-col">
        <section class="cc-box">
          <h3>Kişi bilgileri</h3>
          <div class="cc-grid">
            <bl-input label="Ad soyad" label-fixed :value="f.name" placeholder="Zorunlu" @bl-input="f.name = $event.detail" />
            <bl-input label="Firma" label-fixed :value="f.company" @bl-input="f.company = $event.detail" />
            <bl-input label="E-posta" label-fixed :value="f.email" type="email" @bl-input="f.email = $event.detail" />
            <bl-input label="Telefon" label-fixed :value="f.phone" @bl-input="f.phone = $event.detail" />
            <bl-select label="Kanal" label-fixed :value="f.channel || NONE"
              @bl-select="f.channel = $event.detail?.value === NONE ? '' : String($event.detail?.value ?? '')">
              <bl-select-option v-for="k in KANALLAR" :key="k" :value="k || NONE">{{ k || "—" }}</bl-select-option>
            </bl-select>
          </div>
        </section>

        <section v-if="showSalesProfile" class="cc-box">
          <h3>Müşteri profili</h3>
          <div class="cc-grid">
            <bl-input label="Ad" label-fixed :value="f.profile.first_name" @bl-input="f.profile.first_name = $event.detail" />
            <bl-input label="Soyad" label-fixed :value="f.profile.last_name" @bl-input="f.profile.last_name = $event.detail" />
            <bl-input label="Ülke kodu" label-fixed :value="f.profile.country_code" @bl-input="f.profile.country_code = $event.detail" />
            <bl-input label="Posta kodu" label-fixed :value="f.profile.postal_code" @bl-input="f.profile.postal_code = $event.detail" />
            <bl-textarea class="wide" label="Adres" label-fixed :value="f.profile.address" rows="2" @bl-input="f.profile.address = $event.detail" />
            <bl-select label="Ödeme tercihi" label-fixed :value="f.profile.payment_preference || NONE"
              help-text="Müşterinin genelde tercih ettiği ödeme yöntemi."
              @bl-select="f.profile.payment_preference = $event.detail?.value === NONE ? '' : $event.detail?.value ?? ''">
              <bl-select-option :value="NONE">—</bl-select-option>
              <bl-select-option v-for="(label, key) in paymentPreferences" :key="key" :value="key">{{ label }}</bl-select-option>
            </bl-select>
            <div class="wide">
              <div class="cc-label">Müşteri türü</div>
              <div class="cc-row">
                <bl-checkbox v-for="(label, key) in customerTypes" :key="key" :checked="f.profile.customer_types.includes(key)"
                  @bl-checkbox-change="toggleCustomerType(key, $event.detail)">{{ label }}</bl-checkbox>
              </div>
            </div>
          </div>
          <p v-if="store.contact?.kobidestek_legacy" class="cc-note">KOBİ Destek müşteri kaydı {{ store.contact.kobidestek_legacy.id }}</p>
        </section>

        <!-- Fazın kalbi: bu tarih Bugün kuyruğunu besliyor. -->
        <section class="cc-box">
          <h3>Sonraki adım</h3>
          <p class="cc-note">Tarih verirseniz kişi o gün Görevler listesinde çıkar.</p>
          <div class="cc-step">
            <bl-input label="Tarih" label-fixed :value="f.nextStepAt" type="date" @bl-input="f.nextStepAt = $event.detail" />
            <bl-input label="Ne yapılacak?" label-fixed :value="f.nextStepNote" placeholder="ör. fiyat ver" @bl-input="f.nextStepNote = $event.detail" />
          </div>
          <bl-textarea label="Not" label-fixed :value="f.note" rows="2" @bl-input="f.note = $event.detail" />
        </section>

        <template v-if="store.contact">
          <!-- İlgi etiketleri: kanal "nereden geldi", etiket "neyle ilgileniyor". -->
          <section class="cc-box">
            <h3>İlgi etiketleri</h3>
            <div class="cc-row">
              <bl-tag v-for="t in store.contact.tags" :key="t" size="small" variant="removable" :value="t" :disabled="editBlocked"
                @bl-tag-click="etiketCikar(t)">{{ t }}</bl-tag>
              <bl-input style="width: 180px" size="small" :value="yeniEtiket" placeholder="Etiket ekle…" @keyup.enter="etiketEkle(yeniEtiket)" @bl-input="yeniEtiket = $event.detail" />
            </div>
            <div v-if="etiketOnerileri.length" class="cc-row">
              <span class="cc-note">Kullandıklarınız:</span>
              <bl-tag v-for="t in etiketOnerileri" :key="t" size="small" variant="selectable" :disabled="editBlocked"
                @bl-tag-click="useSuggestion($event, t)">{{ t }}</bl-tag>
            </div>
          </section>

          <!-- SEO tarafıyla CRM'i birleştiren tek yer. -->
          <section class="cc-box">
            <h3>İlgilendiği ürünler</h3>
            <div v-for="p in store.contactProducts" :key="p.sku" class="cc-product">
              <Icon name="box" :size="14" />
              <span>{{ p.name === p.sku ? bagliUrunAdlari.get(p.sku) ?? p.sku : p.name }}</span>
              <bl-button variant="tertiary" kind="neutral" size="small" icon="close" :disabled="editBlocked"
                :label="`${bagliUrunAdlari.get(p.sku) ?? p.name} bağlantısını kaldır`" @bl-click="urunBaginiKaldir(p.sku)" />
            </div>
            <bl-input icon="search" :value="urunArama" aria-label="Bağlanacak ürünü ara"
              :placeholder="typeof store.contact.id === 'string' ? 'Ortak katalogda ürün ara' : 'Ürün ara ve bağla (en az 3 harf)'"
              @bl-input="urunAra($event.detail)" />
            <p v-if="urunHatasi" class="cc-note" role="status">{{ urunHatasi }}</p>
            <div v-if="urunSonuc.length" class="cc-results om-scroll">
              <bl-button v-for="m in urunSonuc" :key="m.sku" class="cc-result" variant="tertiary" kind="neutral"
                :disabled="editBlocked" @bl-click="urunBagla(m)">{{ m.name }}</bl-button>
            </div>
          </section>
        </template>
        <p v-else class="cc-note">Kişiyi kaydettikten sonra temas geçmişi ve sonraki adım takibi açılır.</p>
      </div>

      <div v-if="store.contact" class="cc-col">
        <section class="cc-box">
          <h3>Temas ekle</h3>
          <div class="cc-row">
            <bl-tag v-for="t in TEMAS_TURLERI" :key="t.key" size="small" variant="selectable" :selected="temas.kind === t.key"
              @bl-tag-click="pickKind($event, t.key)">{{ t.label }}</bl-tag>
          </div>
          <bl-input label="Ne konuşuldu?" label-fixed :value="temas.note" @bl-input="temas.note = $event.detail" />
          <!-- Temas + yeni randevu TEK adımda — ayrılırsa ikincisi unutulur. -->
          <div class="cc-step">
            <bl-input label="Sonraki adım tarihi" label-fixed :value="temas.nextStepAt" type="date" @bl-input="temas.nextStepAt = $event.detail" />
            <bl-input label="Sonraki adım" label-fixed :value="temas.nextStepNote" placeholder="isteğe bağlı" @bl-input="temas.nextStepNote = $event.detail" />
          </div>
          <div class="cc-actions">
            <bl-button :disabled="editBlocked" :loading="savingEvent" @bl-click="temasEkle">Temas kaydet</bl-button>
          </div>
        </section>

        <!-- Teklifler: kişinin ne aldığı/almadığı temas geçmişinin bir parçası. -->
        <section v-if="teklifler.length" class="cc-box">
          <h3>Teklifler</h3>
          <bl-table class="dense">
            <bl-table-body>
              <bl-table-row v-for="t in teklifler" :key="t.id" class="cc-clickable" @click="teklifAc(t.id)">
                <bl-table-cell class="row-head">{{ t.no }}</bl-table-cell>
                <bl-table-cell>{{ t.status_label }}</bl-table-cell>
                <bl-table-cell><span class="cell-end">{{ paraB(t.grand_total, t.currency) }}</span></bl-table-cell>
              </bl-table-row>
            </bl-table-body>
          </bl-table>
        </section>

        <section class="cc-box">
          <h3>Temas geçmişi</h3>
          <p v-if="!store.contactEvents.length" class="cc-note">
            Henüz temas kaydı yok. İlk aramayı veya maili buraya yazarsanız, kişinin ne zaman
            hangi konuyla geldiğini sonra hatırlarsınız.
          </p>
          <bl-table v-else class="dense">
            <bl-table-body>
              <bl-table-row v-for="e in store.contactEvents" :key="e.id">
                <bl-table-cell style="width: 1%; white-space: nowrap">{{ tarih(e.at) }}</bl-table-cell>
                <bl-table-cell class="row-head" style="width: 1%; white-space: nowrap">{{ TEMAS_ETIKET[e.kind] ?? e.kind }}</bl-table-cell>
                <bl-table-cell>{{ e.note || "—" }}</bl-table-cell>
              </bl-table-row>
            </bl-table-body>
          </bl-table>
        </section>
      </div>
    </div>

    <ContactConflictModal v-if="sharedContactId && conflictModal" :key="`${sharedContactId}:${conflictModal}`"
      :id="sharedContactId" :name="store.contact?.name || ''" :mode="conflictModal" :history="contactHistory"
      @close="closeConflictModal" @accepted="contactResolved" />
  </section>
</template>

<style scoped>
.card { flex: 1; min-width: 0; overflow-y: auto; padding: var(--bl-size-m) var(--bl-size-xl) var(--bl-size-2xl); }
.head { display: flex; align-items: center; justify-content: space-between; gap: var(--bl-size-m); margin-bottom: var(--bl-size-m); }
.head h2 { margin: 0; font: var(--bl-font-title-1-medium); color: var(--bl-color-neutral-darkest); overflow-wrap: anywhere; }
.head h2:focus { outline: none; }
.head-btns { display: flex; gap: var(--bl-size-2xs); flex: none; }
.conflict-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--bl-size-2xs); margin-bottom: var(--bl-size-m); }
.contact-conflict { display: flex; flex-wrap: wrap; align-items: center; gap: var(--bl-size-2xs); }
.contact-conflict p { margin: 0; font: var(--bl-font-body-text-2); color: var(--red); }
.hint { margin: 0 0 var(--bl-size-m); }

/* İki sütun: solda kişinin bilgileri, sağda temaslar. Dar alanda tek sütuna düşer. */
.cc-layout { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: var(--bl-size-m); align-items: start; }
.cc-layout.single { grid-template-columns: minmax(0, 640px); }
.cc-col { display: flex; flex-direction: column; gap: var(--bl-size-m); min-width: 0; }
.cc-box {
  display: flex; flex-direction: column; gap: var(--bl-size-xs);
  padding: var(--bl-size-m);
  border: 1px solid var(--bl-color-neutral-lighter);
  border-radius: var(--bl-border-radius-l);
  background: var(--bl-color-neutral-full);
}
.cc-box h3 { margin: 0; font: var(--bl-font-title-3-semibold); color: var(--bl-color-neutral-darkest); }
.cc-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--bl-size-xs) var(--bl-size-m); }
.cc-grid .wide { grid-column: 1 / -1; }
.cc-step { display: grid; grid-template-columns: 180px minmax(0, 1fr); gap: var(--bl-size-m); }
.cc-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--bl-size-2xs) var(--bl-size-m); }
.cc-label { margin-bottom: var(--bl-size-3xs); font: var(--bl-font-caption); color: var(--bl-color-neutral-dark); }
.cc-note { margin: 0; font: var(--bl-font-body-text-3); color: var(--bl-color-neutral-dark); }
.cc-actions { display: flex; justify-content: flex-end; }
.cc-product { display: flex; align-items: center; gap: var(--bl-size-2xs); font: var(--bl-font-body-text-2); color: var(--bl-color-neutral-darker); }
.cc-product span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cc-results { display: flex; flex-direction: column; max-height: 220px; overflow-y: auto; border: 1px solid var(--bl-color-neutral-lighter); border-radius: var(--bl-border-radius-m); }
.cc-result { --bl-button-display: block; --bl-button-justify: flex-start; }
.cc-clickable { cursor: pointer; }
@media (max-width: 520px) { .cc-grid, .cc-step { grid-template-columns: minmax(0, 1fr); } }
</style>
