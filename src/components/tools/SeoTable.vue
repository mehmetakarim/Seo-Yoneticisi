<script setup lang="ts">
/**
 * Araç ekranlarının ortak tablo/liste bileşeni (Faz B).
 *
 * ⚠️ **Neden var:** altı SEO araç ekranı kendi tablosunu ayrı ayrı kurmuştu. Ölçüldüğünde
 * `.head` 5, `.note` 4, `.more` 3 ekranda kopyalanmıştı ve `.sku` üst boşluğu bir ekranda
 * 1px, diğerinde 2px'e sapmıştı (brain.md 0at). Kartlarda aynı hastalık Kalem 1/2'de
 * görülmüştü — kopyalanan geometri zamanla sapıyor. Geometri artık **yalnızca burada**.
 *
 * Görsel dil Baklava (Trendyol): `bl-table` satır/hücreleri, filtreler `bl-tag`, eylemler
 * `bl-button`, sayfalama `bl-pagination`. Sütun hizası tablonun kendi yerleşiminden gelir.
 */
import { computed, nextTick, ref, watch } from "vue";
import Icon from "../Icon.vue";
import Tip from "../Tip.vue";

export type ColType = "text" | "num" | "pct" | "badge" | "change" | "actions";
/** İşlem sütununa girebilecek eylemler. Yenisi `ACTIONS`'a eklenir, ekranlar değişmez. */
export type ActionKey =
  | "open"
  | "successor"
  | "canonical"
  | "review"
  | "queue"
  | "redirect"
  | "edit";

export interface TableCol {
  key: string;
  label: string;
  type: ColType;
  /** Sabit genişlik gerekiyorsa; yoksa tür varsayılanı kullanılır. */
  w?: string;
  /** Sayı sütununu vurgula: kayıp kırmızı, kazanç yeşil. */
  emphasis?: "up" | "down";
}
export interface TableAction {
  key: ActionKey;
  /** Bu satır için geçerli değilse: kaybolmaz, pasifleşir — satır ritmi korunur. */
  disabled?: boolean;
  tip?: string;
}
export interface TableRow {
  id: string;
  name?: string;
  /** Adın altındaki ikincil satır (SKU, URL veya halef sonucu). */
  sub?: string;
  /** İkincil satırın baloncuğu — uzun gerekçe metni satıra sığmadığında. */
  subTip?: string;
  /**
   * Verilirse ikincil satır TIKLANABİLİR olur ve bu eylemi yayar.
   *
   * ⚠️ Neden var: İşlem sütunu isimsiz ikonlardan oluşuyor ve bir satırda "sıradaki adım"
   * belirdiğinde (örn. halef önerisi geldi → şimdi canonical ayarlanacak) hangi ikona
   * basılacağı görünmüyordu. Sonucun YAZDIĞI yer, eylemin de durduğu yer olmalı.
   * (Satışta olmayanlar ekranında saha hatası, 2026-08-07.)
   */
  subAction?: ActionKey;
  values?: Record<string, string | number | null | undefined>;
  /** `tip` verilirse rozetin üstünde Baklava ipucu gösterilir. */
  badges?: Record<string, { label: string; tone: string; tip?: string }>;
  changes?: Record<string, { from: string; to: string; tone?: "up" | "down" }>;
  actions?: TableAction[];
  selected?: boolean;
}
export interface Chip {
  label: string;
  /** Rozetteki sayı — **her zaman satır adedi**. Başka bir birim konursa kullanıcı
   *  çipe tıklayınca beklediği kadar satır göremez (saha hatası, 2026-08-07). */
  count?: number;
  /** Sıralama ölçütü gibi ek bilgi buraya; rozete karışmaz. */
  tip?: string;
  active?: boolean;
  onClick?: () => void;
}
export interface TableGroup {
  label: string;
  count?: string;
  meta?: string;
  rows: TableRow[];
}

const props = withDefaults(
  defineProps<{
    cols: TableCol[];
    rows?: TableRow[];
    /** Doluysa gruplu varyant çizilir (Yarışan sayfalar: bir sorgu → N sayfa). */
    groups?: TableGroup[] | null;
    state?: "normal" | "empty" | "loading" | "error";
    summary?: string;
    /** Filtrelerin altında gösterilen tek satırlık açıklama (ör. seçili filtrenin anlamı). */
    note?: string;
    countLabel?: string;
    /**
     * Filtre çipleri, satır satır. Fırsatlar ekranında üç grup var (Kategori · Marka ·
     * durum); etiketsiz tek satır da geçerli — düz liste bir gruptur.
     */
    chipRows?: { label?: string; items: Chip[] }[];
    /**
     * Kuyruktan gelen odak satırı (Faz K). Verilirse bileşen o satırı görünür alana
     * kaydırır. Satırın SEÇİLİ görünmesi çağıranın işi (`TableRow.selected`) — burada
     * yalnızca kaydırma var, iki sorumluluk ayrı.
     */
    focusId?: string;
    emptyLabel?: string;
    emptyHint?: string;
    loadingLabel?: string;
    errorTitle?: string;
    errorDetail?: string;
  }>(),
  {
    rows: () => [],
    groups: null,
    state: "normal",
    summary: "",
    note: "",
    countLabel: "",
    chipRows: () => [],
    focusId: "",
    emptyLabel: "Bu görünümde kayıt yok",
    emptyHint: "Filtreleri genişletin veya yeni bir analiz çalıştırın.",
    loadingLabel: "Analiz sürüyor…",
    errorTitle: "Analiz tamamlanamadı",
    errorDetail: "",
  },
);

const emit = defineEmits<{
  row: [id: string];
  action: [payload: { id: string; key: ActionKey; danger: boolean }];
  retry: [];
}>();

/**
 * Eylem kataloğu — ikon, ipucu ve "dışarıya yazar mı" bilgisi tek yerde.
 *
 * ⚠️ `danger` yalnızca renk değil: mağazaya yazan, geri alınması yeni bir yazma gerektiren
 * eylemler. Çağıran ekran onay diyaloğunu bu bayrağa bakarak açar.
 */
const ACTIONS: Record<ActionKey, { tip: string; icon: string; danger?: boolean }> = {
  // ⚠️ İpucu "Ürünü aç" DEĞİL: Faz İ ile bu tablo kategori/marka/blog satırları da
  // taşıyor ve o satırlarda ürün yok.
  open: { tip: "Sayfayı aç", icon: "external_link" },
  successor: { tip: "Halef öner", icon: "external_share" },
  canonical: { tip: "Canonical ayarla", icon: "link", danger: true },
  review: { tip: "Sonucu incele", icon: "graphic" },
  queue: { tip: "Kuyruğa ekle", icon: "add_note" },
  redirect: { tip: "301 listesine ekle", icon: "go_forward", danger: true },
  // Faz İ: mağaza sayfasının meta ve tanıtım metnini iyileştir. `danger` DEĞİL — panel
  // açıyor, mağazaya dokunmuyor; yazma işi panelin içinde ayrı bir onayla yapılıyor.
  edit: { tip: "Sayfayı iyileştir", icon: "edit" },
};

/** 5 yuva sığıyor; 6. eylemden itibaren son yuva "diğer eylemler" menüsüne dönüşür. */
const MAX_SLOTS = 5;

const sagaYasla = (t: ColType) => t === "num" || t === "pct" || t === "change" || t === "actions";

/** Sütun genişliği: metin sütunları esner, diğerleri içeriği kadar yer tutar. */
function colStyle(col: TableCol) {
  if (col.type === "text") return { "--bl-table-header-cell-min-width": "220px" };
  return { "--bl-table-header-cell-width": "1%" };
}

/* ---- sayfalama: düz listede satır, gruplu varyantta grup sayılır ---- */
const PAGE_SIZES = [15, 30, 50];
const pageOptions = PAGE_SIZES.map((value) => ({ text: String(value), value }));
const page = ref(1);
const perPage = ref(PAGE_SIZES[0]);
const unitCount = computed(() => (props.groups ? props.groups.length : props.rows.length));

/* ---- sıralama: sütun başlığına tıklanır (bl-table). Gruplu varyantta kapalı. ---- */
const sortKey = ref("");
const sortDirection = ref<"asc" | "desc" | "">("");
const sortable = computed(() => !props.groups);
function onSort(event: Event) {
  const [key, direction] = (event as CustomEvent<string[]>).detail;
  sortKey.value = direction ? key : "";
  sortDirection.value = (direction || "") as "asc" | "desc" | "";
  page.value = 1;
}
/** "1.522", "%3,4", "−15" gibi biçimli metinleri sayıya çevirir; sayı değilse null. */
function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value === undefined || value === null) return null;
  let text = String(value).replace(/[%\s$₺]/g, "").replace(/[−–]/g, "-");
  // "1.522" binlik ayraçlı tam sayıdır; "3.4" ondalıktır.
  if (text.includes(",") || /^-?\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, "").replace(",", ".");
  const parsed = Number(text);
  return text !== "" && Number.isFinite(parsed) ? parsed : null;
}
function sortValue(row: TableRow, col: TableCol, first: boolean): string | number | null {
  if (col.type === "badge") return row.badges?.[col.key]?.label ?? null;
  if (col.type === "change") return toNumber(row.changes?.[col.key]?.to);
  if (col.type === "text") return (first ? row.name : row.values?.[col.key])?.toString() ?? null;
  return toNumber(row.values?.[col.key]);
}
const sortedRows = computed<TableRow[]>(() => {
  const index = props.cols.findIndex((col) => col.key === sortKey.value);
  if (index < 0 || !sortDirection.value) return props.rows;
  const col = props.cols[index];
  const sign = sortDirection.value === "asc" ? 1 : -1;
  const collator = new Intl.Collator("tr", { numeric: true, sensitivity: "base" });
  return [...props.rows].sort((a, b) => {
    const x = sortValue(a, col, index === 0);
    const y = sortValue(b, col, index === 0);
    // Boş değerler yönden bağımsız olarak sonda kalır.
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return sign * (typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y)));
  });
});
watch(unitCount, () => { page.value = 1; });
function onPage(event: Event) {
  const detail = (event as CustomEvent<{ selectedPage: number; itemsPerPage: number }>).detail;
  perPage.value = detail.itemsPerPage;
  page.value = detail.selectedPage;
}
/** Odak satırının bulunduğu sayfa; satır yoksa 0. */
function pageOf(id: string): number {
  const index = props.groups
    ? props.groups.findIndex((g) => g.label === id || g.rows.some((r) => r.id === id))
    : sortedRows.value.findIndex((r) => r.id === id);
  return index < 0 ? 0 : Math.floor(index / perPage.value) + 1;
}

/** bl-tag tıklanınca kendi seçimini çevirir; gerçek durum çağıranın `active` değeridir. */
function chipClick(event: Event, chip: Chip) {
  const tag = event.currentTarget as HTMLElement & { selected: boolean };
  chip.onClick?.();
  void nextTick(() => {
    const current = props.chipRows.flatMap((row) => row.items).find((item) => item.label === chip.label);
    tag.selected = !!current?.active;
  });
}

/**
 * Odak satırını görünür alana kaydırır.
 *
 * 🔴 **Tek `nextTick` YETMİYOR** (ölçüldü, 2026-08-08): çağıran ekran aynı anda kırpma
 * sınırını da yükseltiyor (EOL 25 satır çiziyor, hedef 40. satır olabilir) ve liste bir kez
 * daha render ediliyor. İlk denemede satır DOM'da yoktu, `querySelector` null dönüyor ve
 * kaydırma sessizce hiç olmuyordu — satır seçili görünüyor ama ekranın 2.228 piksel
 * altında duruyordu. Bu yüzden satır belirene kadar birkaç kare deneniyor.
 */
const kok = ref<HTMLElement | null>(null);
watch(
  () => props.focusId,
  async (id) => {
    if (!id) return;
    const target = pageOf(id);
    if (target) page.value = target;
    await nextTick();
    const sec = `[data-row-id="${CSS.escape(id)}"]`;
    // ⚠️ Satırı bulmak YETMİYOR: satır DOM'da olsa bile kaydırma kabı o anda henüz
    // yerleşmemiş oluyor (ekran değişimiyle birlikte yeni oluşuyor) ve `scrollIntoView`
    // sessizce hiçbir şey yapmıyor — ölçüldü, `scrollTop` 0'da kalıyordu. Bu yüzden
    // kaydırmanın SONUCU doğrulanıyor; olmadıysa sonraki karede tekrar deneniyor.
    // 20 kare ≈ 320ms; bulunamazsa sessizce vazgeçer (veri değişmiş olabilir —
    // kullanıcıyı rastgele bir yere kaydırmaktansa hiç kaydırma).
    for (let deneme = 0; deneme < 20; deneme++) {
      const el = kok.value?.querySelector(sec);
      if (el) {
        el.scrollIntoView({ block: "center", behavior: "auto" });
        await new Promise((r) => requestAnimationFrame(r));
        const r = el.getBoundingClientRect();
        if (r.top >= 0 && r.bottom <= window.innerHeight) return;
      } else {
        await new Promise((r) => requestAnimationFrame(r));
      }
    }
  },
  { immediate: true },
);

const isNormal = computed(() => props.state === "normal" || props.state === "error");
const isEmpty = computed(() => props.state === "empty");
const isLoading = computed(() => props.state === "loading");
const isError = computed(() => props.state === "error");

/** Gruplu varyant düz bir listeye açılır: grup başlığı + satırlar tek akışta. */
type BodyItem =
  | { kind: "group"; label: string; count?: string; meta?: string }
  | { kind: "row"; row: TableRow; indent: boolean };

const pageItems = computed<BodyItem[]>(() => {
  const start = (page.value - 1) * perPage.value;
  if (props.groups) {
    const out: BodyItem[] = [];
    for (const g of props.groups.slice(start, start + perPage.value)) {
      out.push({ kind: "group", label: g.label, count: g.count, meta: g.meta });
      for (const r of g.rows) out.push({ kind: "row", row: r, indent: true });
    }
    return out;
  }
  return sortedRows.value.slice(start, start + perPage.value).map((row) => ({ kind: "row" as const, row, indent: false }));
});

/** Satırın eylemleri; taşma varsa son yuva "⋯" olur. */
function actionsOf(row: TableRow) {
  const defs = row.actions ?? [];
  const tasma = defs.length > MAX_SLOTS;
  const gorunen = tasma ? defs.slice(0, MAX_SLOTS - 1) : defs;
  const items = gorunen.map((a) => {
    const meta = ACTIONS[a.key];
    return {
      key: a.key,
      icon: meta.icon,
      danger: !!meta.danger,
      disabled: !!a.disabled,
      // Pasif düğmede sebebi söylemek gerekiyor; yoksa "bozuk mu?" diye düşünülüyor.
      tip: a.disabled
        ? `${a.tip ?? meta.tip} · bu satır için geçerli değil`
        : (a.tip ?? meta.tip),
    };
  });
  if (tasma) {
    items.push({ key: "more" as ActionKey, icon: "more_horizontal", danger: false, disabled: false, tip: "Diğer eylemler" });
  }
  return items;
}

function tetikle(row: TableRow, a: { key: ActionKey; danger: boolean; disabled: boolean }) {
  if (a.disabled) return;
  emit("action", { id: row.id, key: a.key, danger: a.danger });
}

function metin(row: TableRow, col: TableCol, ilk: boolean): string {
  if (ilk) return row.name ?? "";
  const v = row.values?.[col.key];
  return v === undefined || v === null || v === "" ? "" : String(v);
}
function sayi(row: TableRow, col: TableCol): string {
  const v = row.values?.[col.key];
  return v === undefined || v === null || v === "" ? "—" : String(v);
}
</script>

<template>
  <div ref="kok" class="tbl-shell">
    <!-- üst şerit: özet + sayaç + filtre etiketleri -->
    <div v-if="summary" class="strip">
      <div class="strip-top">
        <div class="summary">{{ summary }}</div>
        <div class="strip-side">
          <slot name="actions" />
          <span v-if="countLabel" class="count">{{ countLabel }}</span>
        </div>
      </div>
      <div v-for="(cr, ri) in chipRows" :key="ri" class="chips">
        <span v-if="cr.label" class="chips-label">{{ cr.label }}</span>
        <Tip v-for="ch in cr.items" :key="ch.label" :text="ch.tip" placement="bottom">
          <bl-tag size="small" variant="selectable" :selected="!!ch.active" @bl-tag-click="chipClick($event, ch)">
            {{ ch.label }}<span v-if="ch.count !== undefined" class="chip-count">{{ ch.count }}</span>
          </bl-tag>
        </Tip>
      </div>
      <p v-if="note" class="note">{{ note }}</p>
    </div>

    <!-- hata: KALICI ve son başarılı veriyi gizlemez -->
    <bl-alert v-if="isError" class="err" variant="danger" icon :caption="errorTitle" :description="errorDetail || undefined">
      <bl-button slot="action" @bl-click="emit('retry')">Yeniden dene</bl-button>
    </bl-alert>

    <!-- boş: sakin, suçlayıcı değil -->
    <div v-if="isEmpty" class="empty">
      <Icon name="trendUp" :size="24" />
      <div class="empty-label">{{ emptyLabel }}</div>
      <div class="empty-hint">{{ emptyHint }}</div>
    </div>

    <bl-table v-else class="tbl" aria-label="SEO rapor tablosu" :sortable="sortable" :sort-key="sortKey" :sort-direction="sortDirection" @bl-sort="onSort">
      <bl-table-header>
        <bl-table-row>
          <bl-table-header-cell v-for="col in cols" :key="col.key" :style="colStyle(col)" :sort-key="sortable && col.type !== 'actions' ? col.key : undefined">
            <span class="cell" :class="{ right: sagaYasla(col.type) }">{{ col.label }}</span>
          </bl-table-header-cell>
        </bl-table-row>
      </bl-table-header>

      <bl-table-body v-if="isNormal">
        <template v-for="(item, i) in pageItems" :key="item.kind === 'row' ? item.row.id : `g${i}`">
          <!-- grup başlığı: ilk hücrede yazılır, satır boyunca tek şerit gibi görünür -->
          <bl-table-row v-if="item.kind === 'group'" class="group" :data-row-id="item.label">
            <bl-table-cell v-for="(col, ci) in cols" :key="col.key">
              <span v-if="ci === 0" class="group-left">
                <Icon name="search" :size="13" class="group-icon" />
                <span class="group-label">{{ item.label }}</span>
                <span v-if="item.count" class="group-count">{{ item.count }}</span>
              </span>
              <span v-else-if="ci === cols.length - 1 && item.meta" class="cell right group-meta">{{ item.meta }}</span>
            </bl-table-cell>
          </bl-table-row>

          <bl-table-row
            v-else
            class="row"
            :class="{ sel: item.row.selected }"
            :data-row-id="item.row.id"
            @click="emit('row', item.row.id)"
          >
            <bl-table-cell v-for="(col, ci) in cols" :key="col.key">
              <!-- metin: ad + ikincil satır -->
              <div v-if="col.type === 'text'" class="cell text" :class="{ indent: ci === 0 && item.indent }">
                <div class="cell-name">{{ metin(item.row, col, ci === 0) }}</div>
                <template v-if="ci === 0 && item.row.sub">
                  <Tip :text="item.row.subTip" placement="bottom">
                    <span v-if="item.row.subAction" class="cell-sub-link" @click.stop>
                      <bl-button variant="tertiary" size="small"
                        @bl-click="emit('action', { id: item.row.id, key: item.row.subAction, danger: false })">
                        {{ item.row.sub }}
                      </bl-button>
                    </span>
                    <div v-else class="cell-sub">{{ item.row.sub }}</div>
                  </Tip>
                </template>
              </div>

              <!-- sayı / yüzde -->
              <span v-else-if="col.type === 'num' || col.type === 'pct'" class="cell right cell-num" :class="col.emphasis">
                {{ sayi(item.row, col) }}
              </span>

              <!-- rozet -->
              <span v-else-if="col.type === 'badge'" class="cell">
                <Tip :text="item.row.badges?.[col.key]?.tip">
                <bl-badge
                  size="small"
                  :style="{
                    '--bl-badge-bg-color': `var(--badge-${item.row.badges?.[col.key]?.tone ?? 'tamamlandi'}-bg)`,
                    '--bl-badge-color': `var(--badge-${item.row.badges?.[col.key]?.tone ?? 'tamamlandi'}-c)`,
                  }"
                >{{ item.row.badges?.[col.key]?.label ?? "—" }}</bl-badge>
                </Tip>
              </span>

              <!-- değişim: önce soluk → sonra vurgulu -->
              <span v-else-if="col.type === 'change'" class="cell right cell-change">
                <span class="from">{{ item.row.changes?.[col.key]?.from ?? "—" }}</span>
                <Icon name="arrowRight" :size="11" class="arrow" />
                <span class="to" :class="item.row.changes?.[col.key]?.tone">
                  {{ item.row.changes?.[col.key]?.to ?? "—" }}
                </span>
              </span>

              <!-- işlem sütunu. Yerel tıklama satıra sızmasın diye sarmalayıcıda durdurulur. -->
              <div v-else-if="col.type === 'actions'" class="cell right cell-actions" @click.stop>
                <bl-button
                  v-for="a in actionsOf(item.row)"
                  :key="a.key"
                  size="small"
                  variant="tertiary"
                  :kind="a.danger ? 'danger' : 'neutral'"
                  :icon="a.icon"
                  :label="a.tip"
                  :title="a.tip"
                  :disabled="a.disabled"
                  @bl-click="tetikle(item.row, a)"
                />
              </div>
            </bl-table-cell>
          </bl-table-row>
        </template>
      </bl-table-body>
    </bl-table>

    <div v-if="isLoading" class="loading" role="status">
      <bl-spinner size="var(--bl-size-m)" />
      {{ loadingLabel }}
    </div>

    <div v-if="isNormal && unitCount > PAGE_SIZES[0]" class="pager">
      <bl-pagination
        has-select
        select-label="Sayfa başına"
        .currentPage="page"
        .totalItems="unitCount"
        .itemsPerPage="perPage"
        .itemsPerPageOptions="pageOptions"
        @bl-change="onPage"
      />
    </div>
  </div>
</template>

<style scoped>
.tbl-shell {
  border: 1px solid var(--bl-color-neutral-lighter);
  border-radius: var(--bl-border-radius-l);
  background: var(--bl-color-neutral-full);
  overflow: hidden;
}

/* ---- üst şerit ---- */
.strip {
  padding: var(--bl-size-xs) var(--bl-size-m);
  border-bottom: 1px solid var(--bl-color-neutral-lighter);
}
.strip-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--bl-size-xs);
  flex-wrap: wrap;
}
.strip-side { display: flex; align-items: center; gap: var(--bl-size-xs); flex-wrap: wrap; }
.note { margin: var(--bl-size-2xs) 0 0; font: var(--bl-font-body-text-3); color: var(--bl-color-neutral-dark); }
.summary { font: var(--bl-font-title-3-regular); color: var(--bl-color-neutral-darker); }
.count { font: var(--bl-font-body-text-3); color: var(--bl-color-neutral-dark); font-variant-numeric: tabular-nums; }
.chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bl-size-2xs);
  margin-top: var(--bl-size-xs);
}
.chips-label { font: var(--bl-font-body-text-3); color: var(--bl-color-neutral-dark); flex: none; min-width: 52px; }
.chip-count { margin-inline-start: var(--bl-size-3xs); opacity: 0.7; font-variant-numeric: tabular-nums; }

.err { display: block; margin: var(--bl-size-xs) var(--bl-size-m); }

/* ---- tablo: Baklava bl-table. Kenarlık kabuktan geldiği için tablonun kendi çerçevesi
   görünmez; hücre dolgusu sıkı veri tabloları için Baklava ölçeğinden küçük adım. ---- */
.tbl { height: auto; }
.tbl bl-table-header-cell,
.tbl bl-table-cell {
  padding: var(--bl-size-2xs) var(--bl-size-xs);
  border-inline-start: none;
}
.tbl bl-table-header-cell { border-top: none; }
.cell { display: block; min-width: 0; white-space: nowrap; }
.cell.text { white-space: normal; }
.cell.right { margin-inline-start: auto; text-align: right; white-space: nowrap; }
.indent { padding-inline-start: var(--bl-size-m); }

.row { cursor: pointer; }
.row.sel bl-table-cell { background-color: var(--bl-color-primary-contrast); }

.cell-name { color: var(--bl-color-neutral-darkest); }
.cell-sub {
  font: var(--bl-font-body-text-3);
  color: var(--bl-color-neutral-dark);
  overflow-wrap: anywhere;
}
.cell-sub-link { display: block; margin-inline-start: calc(-1 * var(--bl-size-2xs)); }
.cell-num { font-variant-numeric: tabular-nums; }
.cell-num.down { color: var(--red); font-weight: var(--bl-font-weight-semibold); }
.cell-num.up { color: var(--green); font-weight: var(--bl-font-weight-semibold); }
.cell-change {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--bl-size-3xs);
  font-variant-numeric: tabular-nums;
}
.cell-change .from, .cell-change .arrow { color: var(--bl-color-neutral-light); }
.cell-change .to { font-weight: var(--bl-font-weight-semibold); }
.cell-change .to.down { color: var(--red); }
.cell-change .to.up { color: var(--green); }
.cell-actions { display: flex; align-items: center; justify-content: flex-end; gap: var(--bl-size-4xs); }

/* ---- gruplu varyant ---- */
.group bl-table-cell { background-color: var(--bl-color-neutral-lightest); }
.group-left { display: flex; align-items: center; gap: var(--bl-size-2xs); white-space: nowrap; }
.group-icon { color: var(--bl-color-neutral-dark); }
.group-label { font-weight: var(--bl-font-weight-semibold); color: var(--bl-color-neutral-darkest); }
.group-count, .group-meta { font: var(--bl-font-body-text-3); color: var(--bl-color-neutral-dark); }

/* ---- durumlar ---- */
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--bl-size-2xs);
  padding: var(--bl-size-4xl) var(--bl-size-xl);
  color: var(--bl-color-neutral-light);
}
.empty-label { font: var(--bl-font-title-3-medium); color: var(--bl-color-neutral-dark); }
.empty-hint { font: var(--bl-font-body-text-3); }
.loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--bl-size-2xs);
  padding: var(--bl-size-xl);
  font: var(--bl-font-body-text-2);
  color: var(--bl-color-neutral-dark);
}
.pager {
  display: flex;
  justify-content: flex-end;
  padding: var(--bl-size-xs) var(--bl-size-m);
  border-top: 1px solid var(--bl-color-neutral-lighter);
}
</style>
