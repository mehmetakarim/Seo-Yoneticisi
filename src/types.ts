export type MetaBadge = "eksik" | "hatali" | "uygun" | "tamamlandi";
export type OverallStatus =
  | "eksik"
  | "hatali"
  | "bekliyor"
  | "uygun"
  | "tamamlandi";

export interface SyncSummary {
  run_at: string;
  active: number;
  added: number;
  updated: number;
  deleted: number;
  duplicate_skipped: number;
}

export interface ProductRow {
  sku: string;
  name: string;
  brand: string | null;
  img_url: string | null;
  meta_badge: MetaBadge;
  details_badge: MetaBadge;
  overall: OverallStatus;
  meta_done: boolean;
  details_done: boolean;
  tech_done: boolean;
  image_count: number;
  /** Doluysa: onaydan sonra feed verisi değişti; değişen alanların adı ("ad, açıklama"). */
  feed_changed: string | null;
  /** SEO sağlık skoru 0–100 (Faz D). ⚠️ `overall`ın yerine değil, yanına. */
  health: number;
  /** Skoru düşüren bileşenler — baloncukta gösteriliyor. */
  health_missing: HealthMissing[];
}

export interface ProductDetail {
  catalog_only?: boolean;
  ideasoft_verification?: {
    scope: string;
    parts: Partial<Record<"meta" | "details" | "tech", string>>;
  };
  local_meta_draft?: boolean;
  local_details_draft?: boolean;
  local_tech_draft?: boolean;
  seo_revision?: number | null;
  team_seo_scope?: string;
  team_catalog_revision?: number;
  sku: string;
  name: string;
  brand: string | null;
  main_category: string | null;
  category: string | null;
  quantity: number | null;
  url: string | null;
  img_url: string | null;
  title: string | null;
  descriptions: string | null;
  keywords: string | null;
  search_keywords: string | null;
  details: string | null;
  meta_status: string;
  details_status: string;
  target_keyword: string | null;
  draft_title: string | null;
  draft_descriptions: string | null;
  draft_keywords: string | null;
  draft_search_keywords: string | null;
  draft_details: string | null;
  badge: MetaBadge;
  details_badge: MetaBadge;
  overall: OverallStatus;
  // Faz 7: galeri görselleri + skoru
  gallery: string[];
  image_count: number;
  image_badge: MetaBadge;
  image_check: ImageCheck[] | null;
  // Faz 8: teknik özellik tablosu
  tech_source_text: string | null;
  tech_specs: TechGroup[] | null;
  tech_status: string;
  tech_badge: MetaBadge;
  tech_history: TechVersionMeta[];
  ideasoft_pushed_at: string | null;
  ideasoft_seo_rule: number | null;
  /** İçeriği hangi Gemini modelinin ürettiği. Zincir kotaya takıldıkça alt modellere
   *  düşüyor; kullanıcı bunu görüp limitler yenilendiğinde yeniden üretebilir. */
  meta_model: string | null;
  details_model: string | null;
  tech_model: string | null;
  /** Yeniden üretimden önceki hâller (en yeni başta). */
  meta_history: MetaVersionMeta[];
  details_history: DetailsVersionMeta[];
  /** Doluysa: onaydan sonra feed verisi değişti — bkz. ProductRow.feed_changed. */
  feed_changed: string | null;
  feed_fingerprint?: string | null;
  feed_diff?: FeedDiff | null;
}

export interface MetaVersionMeta {
  at: string;
  title: string;
  model: string;
}
export interface DetailsVersionMeta {
  at: string;
  words: number;
  model: string;
}

/** IdeaSoft gönderim öncesi fark önizlemesi. */
export interface IdeasoftRemote {
  id: number;
  sku: string;
  name: string;
  page_title: string;
  meta_description: string;
  meta_keywords: string;
  search_keywords: string;
  target_keyword: string;
  details: string;
  extra_details: string;
  seo_rule_count: number | null;
}
export interface IdeasoftPreview {
  id: number;
  remote: IdeasoftRemote;
  local: Record<string, unknown>;
  confirmation?: string;
}

/** Önceki teknik tablo sürümünün özeti (en yeni başta). */
export interface TechVersionMeta {
  at: string;
  rows: number;
  groups: number;
  model?: string;
}

export interface TechRow {
  label: string;
  value: string;
}
export interface TechGroup {
  group: string;
  rows: TechRow[];
}
export interface TechSpecsResult {
  groups: TechGroup[];
  /** Kaynakta doğrulanamadığı için atılan satırların etiketleri. */
  dropped: string[];
}

export interface ImageCheck {
  url: string;
  width: number;
  height: number;
  is_square: boolean;
  meets_min: boolean;
  ok: boolean;
  error: string | null;
}

export interface Settings {
  feed_url: string;
  gemini_api_key: string;
  capsolver_api_key: string;
  seo_country: string;
  gsc_site_url: string;
  gsc_client_email: string;
  ideasoft_domain: string;
  ideasoft_token: string;
  ideasoft_active: boolean;
  theme: string | null;
  last_backup_at: string | null;
}

// Faz 4: gerçek SEO araştırma verisi (Rust SeoInsights ile birebir).
export interface KeywordCand {
  keyword: string;
  difficulty: number;
  volume: number;
  kind: string; // "idea" | "question"
}
export interface KeywordDifficulty {
  keyword: string;
  difficulty: number;
  shortage: number;
  last_update: string;
}
export interface GscQuery {
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}
export interface TrendTerm {
  term: string;
  volume: number;
}
export interface DomainOverview {
  domain: string;
  domain_rating: number;
  backlinks: number;
  ref_domains: number;
}
export interface SeoInsights {
  seed: string;
  target_candidates: KeywordCand[];
  seed_difficulty: KeywordDifficulty | null;
  gsc_queries: GscQuery[];
  trends: TrendTerm[];
  domain: DomainOverview | null;
  fetched_at: string;
  notes: string[];
}

export type FilterKey =
  | "eksik"
  | "hatali"
  | "bekliyor"
  | "uygun"
  | "tamamlandi"
  | "degisti"
  | "tumu";

/** Fırsat analizi: bir ürünün neden listede olduğu. */
export type OpportunityReason = "second_page" | "no_clicks" | "low_ctr";

export interface Opportunity {
  sku: string;
  name: string;
  url: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  /** Konumunun getirmesi gereken tıklamanın kaçını alamıyor — sıralama buna göre. */
  missed_clicks: number;
  reason: OpportunityReason;
  /** Bağlam alanları — eski önbellekte olmayabilir, bu yüzden boş string dönebilir. */
  category: string;
  brand: string;
  meta_status: string;
  details_status: string;
}

/** Ürünün SEO iş durumu — "üret" ile "neden işe yaramadı?" farklı işler. */
export type WorkState = "untouched" | "partial" | "worked";

export function workState(o: Opportunity): WorkState {
  const m = o.meta_status === "done";
  const d = o.details_status === "done";
  if (m && d) return "worked";
  if (!m && !d) return "untouched";
  return "partial";
}

export interface InvisibleProduct {
  sku: string;
  name: string;
  url: string;
}

/** Satışta olmayan ama trafik alan sayfa — katalogda yok, Google'da hâlâ sıralanıyor. */
export interface EolPage {
  url: string;
  slug: string;
  clicks: number;
  impressions: number;
  position: number;
}

/** Bir ürünün BELİRLİ BİR SORGUDAKİ fırsatı — "ne yazmalıyım" katmanı. */
export interface QueryOpportunity {
  sku: string;
  name: string;
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  missed_clicks: number;
}

export interface CannibalPage {
  sku: string;
  name: string;
  clicks: number;
  impressions: number;
  position: number;
}

/** Aynı sorguda yarışan kendi sayfalarımız. Tespit; birleştirme kararı operatörde. */
export interface Cannibalization {
  query: string;
  clicks: number;
  impressions: number;
  pages: CannibalPage[];
}

/** Önceki döneme göre gerileyen sayfa. */
export interface Decay {
  sku: string;
  name: string;
  clicks_now: number;
  clicks_before: number;
  position_now: number;
  position_before: number;
  clicks_lost: number;
}

export interface OpportunityReport {
  analyzed_at: string;
  days: number;
  performance?: {
    current: { clicks: number; impressions: number };
    previous: { clicks: number; impressions: number } | null;
  };
  opportunities: Opportunity[];
  /** GSC'de hiç satırı olmayanlar — farklı bir iş (indeksleme), ayrı listede. */
  invisible: InvisibleProduct[];
  total_products: number;
  matched: number;
  /** En çok tıklama alan başta. */
  eol: EolPage[];
  eol_clicks: number;
  striking: QueryOpportunity[];
  cannibalization: Cannibalization[];
  decay: Decay[];
  /** Faz İ — eski önbellekte yok, `?? []` ile okunmalı. */
  content_gaps?: ContentGap[];
  navigational?: Navigational[];
  /** GSC'de satırı olan bütün ürünlerin trafiği; bu alandan önceki raporlarda yok. */
  product_traffic?: { sku: string; clicks: number; impressions: number; position: number }[];
}

/** EOL sayfa için halef ürün adayı (deterministik sıralama — öneri değil, aday). */
export interface SuccessorCandidate {
  sku: string;
  name: string;
  score: number;
}

/** Yapay zekânın halef kararı. `sku` boşsa "uygun halef yok" demektir. */
export interface SuccessorSuggestion {
  sku: string | null;
  name: string | null;
  url: string | null;
  reason: string;
  model: string;
  candidates: SuccessorCandidate[];
}

export interface CatalogSyncResult {
  fetched: number;
  synced_at: string;
  matched_eol: number;
}

/** Canonical yazmadan önce gösterilen fark. */
export interface CanonicalPreview {
  product_id: number;
  product_name: string;
  /** Canonical'ın işaret edeceği ürünün adı. */
  target_name: string;
  current: string;
  proposed: string;
  will_create: boolean;
}

/** IdeaSoft'ta bulunan ürün — canonical hedefi seçerken listelenir. */
export interface CatalogMatch {
  slug: string;
  id: number;
  name: string;
  /** 🔴 Yerel aramada dolu, katalog senkronu eşleşmesinde boş. Ürün bağlarken **bunu**
   *  kullanın; `slug` adresin son parçası, SKU değil (bkz. ideasoft_cmd.rs açıklaması). */
  sku: string;
  status: number;
  stock: number;
  canonical: string;
  currency_abbr?: string | null;
}

/** Asistan sohbetindeki tek mesaj. `role` Gemini'nin beklediği adlandırma. */
export interface ChatMessage {
  role: "user" | "model";
  text: string;
}

/**
 * Akış olayı. `thinking` gerçek bir sinyal: Gemma akışta iç muhakemesini de yayınlıyor,
 * onu filtreliyoruz ama "model çalışıyor" bilgisini arayüze taşıyoruz.
 */
export type AssistantEvent = { kind: "thinking" } | { kind: "chunk"; text: string };

/** Kaydedilmiş bir sohbetin liste görünümü (mesaj gövdeleri taşınmaz). */
export interface ChatSessionMeta {
  id: number;
  title: string;
  /** Hangi araç ekranının verisiyle konuşulduğu; boş olabilir. */
  tool_page: string;
  messages: number;
  model: string;
  updated_at: string;
}

/** Onay anındaki hâl ile şu anki feed verisi arasındaki tek alanlık fark. */
export interface FeedFieldDiff {
  field: string;
  old: string;
  new: string;
}

/** "Ne değişti?" cevabı — bkz. `get_feed_diff` komutu. */
export interface FeedDiff {
  /** false ise önceki değerler kayıtlı değil (ürün, özellik eklenmeden önce onaylanmış). */
  has_snapshot: boolean;
  changed_fields: string[];
  fields: FeedFieldDiff[];
  images_old: string[];
  images_new: string[];
}

/** IdeaSoft "Getir" sonucu — mesaj arka uçta kuruluyor (bkz. `IdeasoftPull`). */
export interface IdeasoftPull {
  detail: ProductDetail;
  message: string;
}

/** Genel Bakış'taki "Sonuçlar" şeridi — bkz. `get_outcome_summary`. */
export interface OutcomeSummary {
  snapshots: number;
  oldest_window: string;
  measured_events: number;
  improved: number;
  flat: number;
  worse: number;
  measuring: number;
  insufficient: number;
  net_delta_clicks: number;
}

/**
 * "Sonuç" rozeti — bir gönderimden 28 gün sonra ne olduğu.
 *
 * ⚠️ Kimlik İKİ ALANLI: ürün gönderimlerinde `sku`, içerik gönderimlerinde (kategori/marka/
 * blog) `url`. Sözlük `sku || url` ile anahtarlanmalı — yalnızca `sku` kullanılırsa bütün
 * içerik rozetleri boş anahtarda çakışır.
 */
export interface OutcomeBadge {
  sku: string;
  url: string;
  label: string;
  tone: string;
  tip: string;
}

export interface TimelineItem {
  at: string;
  kind: string;
  label: string;
  outcome_label: string | null;
  outcome_tone: string | null;
  outcome_tip: string | null;
}

/** Ürün detayındaki olay/sonuç zaman çizelgesi. */
export interface ProductTimeline {
  items: TimelineItem[];
  /** false ise ürün ölçülemiyor — mağazaya gönderim kaydı yok. */
  has_store_event: boolean;
}

/** Geçmiş tohumlama sonucu. */
export interface SeedResult {
  snapshots_added: number;
  rows_written: number;
  events_backfilled: number;
  skipped_existing: number;
}

// ---------------------------------------------------------------------------
// Bugün kuyruğu (Faz K)
// ---------------------------------------------------------------------------

/** İş türü kovası. Rust `seo_core::queue::Bucket` ile birebir. */
export type Bucket =
  | "urgent"
  | "leverage"
  | "leak"
  | "review"
  | "upkeep"
  | "contact"
  | "content"
  | "abandoned"
  | "cost"
  | "sold_page"
  | "no_sales";

/** Madde kimliği: ürün maddeleri sku, satışta olmayan sayfalar slug, müşteriler kişi
 *  kimliği taşır.
 *  ⚠️ EOL satırlarında sku YOK — bu yüzden ayrı kimlik uzayları var. */
export interface ItemRef {
  /** ⚠️ `query` (Faz İ): içerik maddesi sayfayı değil SORGUYU taşıyor — aynı sayfa birden
   *  çok sorguda açık verebiliyor, kimliği sayfaya bağlamak farklı işleri tek maddeye
   *  çökertirdi. */
  kind: "product" | "page" | "contact" | "query" | "cart" | "cost";
  ref: string;
}

export interface QueueItem {
  reference: ItemRef;
  bucket: Bucket;
  title: string;
  /** Tek cümlelik gerekçe — her zaman gerçek bir metrikten türer. */
  reason: string;
  clicks: number;
  score: number;
  /** Maddeyi açacak ekran. */
  page: string;
  /** O ekranda odaklanacak satırın kimliği. */
  focus_id: string;
  minutes: number;
  /** Süre ölçüldü mü? false ise elle yazılmış tahmin (Faz S ölçüyor). */
  minutes_measured: boolean;
  /** Aynı ürünün diğer kovalardaki sebepleri. */
  also: string[];
  /** Bugün "yapıldı" işaretlendi mi — madde listeden düşmez, üstü çizili kalır. */
  done: boolean;
}

export interface BucketCount {
  bucket: Bucket;
  label: string;
  candidates: number;
}

export interface TodayQueue {
  items: QueueItem[];
  analyzed_at: string;
  hidden: number;
  /** Listede kaç madde "yapıldı" — ilerleme çubuğu bunu gösteriyor. */
  done_count: number;
  bucket_counts: BucketCount[];
  /** Yapıldı ama sonucu henüz ölçülemeyen iş sayısı (28 günlük pencere). */
  in_flight: number;
  /** Sonuç kontrolü kovası boşsa en erken dolacağı tarih; doluysa "". */
  review_ready_at: string;
}

// ---------------------------------------------------------------------------
// Odak seansı (Faz S)
// ---------------------------------------------------------------------------

/** Seansta o an kilitli iş — aynı anda YALNIZCA BİR tane. */
export interface LockedItem {
  item_id: number;
  kind: string;
  reference: string;
  bucket: Bucket;
  title: string;
  reason: string;
  page: string;
  focus_id: string;
  /** Bu iş ne zaman kilitlendi — "bu işte 4 dakikadır" için. */
  started_at: string;
}

export interface FocusState {
  /** null ise seans yok. */
  session_id: number | null;
  started_at: string;
  planned_minutes: number;
  break_minutes: number;
  locked: LockedItem | null;
  done_count: number;
  skipped_count: number;
}

/** Seans özeti — sakin bir bilanço, kutlama değil. */
export interface FocusSummary {
  done_count: number;
  skipped_count: number;
  minutes: number;
  /** "queue_empty" | "time_up" | "stopped" */
  ended_reason: string;
  /** [kova, adet] — bitirilen işlerin dağılımı. */
  buckets: [string, number][];
}

/** Ayarlar ekranı için: kova başına kaç ölçüm birikti. */
export interface CalibrationRow {
  /** ⚠️ `string` DEĞİL: gevşek tip yüzünden Faz C'nin 6. kovası Ayarlar'da ham anahtar
   *  olarak görünecekti (bkz. SettingsPage.vue'daki not). */
  bucket: Bucket;
  samples: number;
  /** Yeterli örnek yoksa null — "henüz ölçülmedi". */
  minutes: number | null;
}

// ---------------------------------------------------------------------------
// EOL karar deposu + sağlık skoru (Faz D)
// ---------------------------------------------------------------------------

/** Bir bileşenin eksikliği: etiket + kaybedilen puan. */
export interface HealthMissing {
  label: string;
  points: number;
}

/** Satışta olmayan bir sayfa için verilmiş karar. */
export interface EolDecision {
  slug: string;
  url: string;
  /** "redirect_301" | "canonical" | "keep" (bilinçli tutuluyor) */
  action: string;
  target_slug: string | null;
  target_sku: string | null;
  /** "ai" | "manual" — hedefi model mi önerdi, siz mi seçtiniz. */
  source: string;
  decided_at: string;
  /** CSV'ye çıkmış mı — "bunu panele girdim mi?" sorusu. */
  exported_at: string | null;
}

/** CSV üretim özeti. */
export interface ExportSummary {
  decided_rows: number;
  undecided_rows: number;
  bytes: number;
  path: string;
}

// ---------------------------------------------------------------------------
// CRM ince dilim (Faz C)
// ---------------------------------------------------------------------------

/** Müşteri kaydı. ⚠️ Kişisel veri — asistan bağlamına GİRMİYOR (bkz. assistantSources.ts). */
export type ContactId = number | string;

export interface Contact {
  id: ContactId;
  revision?: number;
  name: string;
  company: string;
  email: string;
  phone: string;
  /** "mail" | "telefon" | "instagram" | "fuar" | "referans" | "site müşterisi" | "diğer" — boş olabilir. */
  channel: string;
  note: string;
  last_contact_at: string | null;
  /** Fazın kalbi: tarih verildiği gün kuyruğa iş düşer, dönüş yapılınca temizlenir. */
  next_step_at: string | null;
  next_step_note: string;
  archived: boolean;
  event_count: number;
  sales_profile?: import("./kobidestekSales").SalesProfile;
  kobidestek_legacy?: import("./kobidestekSales").LegacyCustomer | null;
  /** İlgi etiketleri — tek sorguda geliyor, satır başına ek istek yok. */
  tags: string[];
}

/** Kişi ↔ ürün bağı. İki yön de aynı tabloyu sorguluyor, kopya kayıt yok. */
export interface ContactProduct {
  sku: string;
  /** Kişi kartında ürün adı, ürün detayında kişi adı ("Ahmet Yılmaz · Kurumsal BT"). */
  name: string;
  contact_id: ContactId;
  at: string;
}

/** CSV önizlemesi — hiçbir şey yazılmadan önce gösterilen zorunlu adım. */
export interface CsvPreview {
  headers: string[];
  rows: string[][];
  total_rows: number;
  delimiter: string;
  /** Uygulamanın tahmini: `fields` sırasıyla sütun indeksleri. */
  mapping: (number | null)[];
  /** [anahtar, okunur ad] — eşleştirme satırları buradan çiziliyor. */
  fields: [string, string][];
}

export interface ImportSummary {
  added: number;
  updated: number;
  skipped: number;
  skip_reason: string;
}

/** Sessizlik eşiği. ⚠️ `days: 0` = KAPALI; öneri yalnızca yeterli veride dolu. */
export interface SilenceState {
  days: number;
  suggestion: number | null;
  sample_contacts: number;
}

/** Temas kaydı — CRM'in kendi olay günlüğü (`work_events` DEĞİL). */
export interface ContactEvent {
  id: ContactId;
  at: string;
  /** "call" | "email" | "meeting" | "note" | "followup_done" */
  kind: string;
  note: string;
}

// ---------------------------------------------------------------------------
// Teklif (Faz T)
// ---------------------------------------------------------------------------

export type MarginState = "ok" | "low" | "negative";

/** Marj — **teklifin para biriminde**. Çevrim satır eklenirken bir kez yapıldı. */
export interface Margin {
  amount: number;
  pct: number;
  state: MarginState;
}

export interface TaxRow {
  rate: number;
  base: number;
  amount: number;
}

export interface QuoteItem {
  id: number | string;
  /** null = elle satır (montaj, nakliye). */
  sku: string | null;
  name: string;
  qty: number;
  unit_price: number;
  tax_rate: number;
  /** 🔴 Yalnızca uygulama içi — müşteriye giden çıktıya ASLA girmez. */
  cost: number | null;
  net: number;
  margin: Margin | null;
}

export interface Quote {
  id: number | string;
  no: string;
  contact_id: ContactId | null;
  contact_name: string;
  /** "draft" | "sent" | "won" | "lost" | "expired" */
  status: string;
  status_label: string;
  /** "USD" | "TRY" */
  currency: string;
  /** Yalnızca USD teklifte USD OLMAYAN ürün varsa gerekiyor. */
  fx_rate: number | null;
  fx_date: string | null;
  valid_until: string | null;
  note: string;
  close_reason: string;
  created_at: string;
  updated_at?: string | null;
  sent_at: string | null;
  items: QuoteItem[];
  subtotal: number;
  /** Orana göre kırılım — katalogda iki KDV oranı var (%20 ve %10). */
  taxes: TaxRow[];
  tax_total: number;
  grand_total: number;
  margin: Margin | null;
  version_count: number;
  revision?: number;
  /** Teklifin sahibi olan ekip üyesi; yerel kipte ve eski tekliflerde yok. */
  owner_id?: string | null;
  sales_context?: import("./kobidestekSales").SalesContext;
  kobidestek_legacy?: import("./kobidestekSales").LegacyQuote | null;
}

/** Müşteriye giden belge — iki biçim birden (mail'e yapıştırma için). */
export interface QuoteDoc {
  html: string;
  text: string;
}

/** Teklif özeti; kayıp nedenleri raporlanabilsin diye (fazın bitiş şartı). */
export interface QuoteSummary {
  open_count: number;
  won_count: number;
  lost_count: number;
  won_totals: [string, number][];
  lost_reasons: [string, number][];
}

// ===================== Gemini model zinciri ve kullanım (Faz G) =====================

/** Ayarlardaki iki zincir + koddaki varsayılanlar ("Varsayılana dön" için). */
export interface ModelChains {
  uretim: string[];
  sohbet: string[];
  uretim_varsayilan: string[];
  sohbet_varsayilan: string[];
}

export interface ModelKullanim {
  model: string;
  istek: number;
  /** HTTP 429 sayısı — "limit gerçekten darboğaz mı?" göstergesi. */
  kota_hatasi: number;
}

export interface GunlukKullanim {
  gun: string;
  istek: number;
  kota_hatasi: number;
}

/**
 * 🔴 Burada **kalan hak alanı YOK** ve bilinçli olarak yok. Sayabildiğimiz tek şey bu
 * uygulamanın gönderdikleri; aynı anahtar başka yerde kullanılırsa sayı eksiktir. Eksik bir
 * sayıyı "20 hakkın var" diye sunmak, olmayan bir kapasiteyi varmış gibi gösterirdi.
 */
export interface GeminiKullanim {
  bugun: ModelKullanim[];
  gunler: GunlukKullanim[];
  uretim: number;
  uretim_basina_istek: number;
  gun_siniri: string;
}

// ===================== İçerik açığı (Faz İ) =====================

export type PageKind = "product" | "category" | "brand" | "blog" | "home" | "other";
export type GapKind = "intent_mismatch" | "no_page" | "wrong_match";

/**
 * Sıralanan sayfanın tipi sorgunun niyetini karşılamıyor.
 *
 * ⚠️ "İçerik yok" ile karıştırılmamalı. Ölçüm (2026-08-12) gösterdi ki teamviewer/veeam/
 * fortinet için bir sayfa VAR ve sıralanıyor — eksik olan o sorgunun niyetine uygun sayfa.
 */
export interface ContentGap {
  query: string;
  page: string;
  page_kind: PageKind;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  missed_clicks: number;
  kind: GapKind;
}

/**
 * Kovalanmayacak sorgu — kuyruğa girmez.
 *
 * 🔴 Gizlenmiyor, gerekçesiyle gösteriliyor: kullanıcı "bu hacim neden listede yok?"
 * sorusunu sorabilmeli ve cevabı görebilmeli.
 */
export interface Navigational {
  query: string;
  impressions: number;
  clicks: number;
  ctr: number;
  position: number;
  reason: string;
}

/** Envanter senkron sonucu: tip başına kayıt · GSC'de görünen · eksik alanı olan. */
export interface StorePageSyncResult {
  total: number;
  by_kind: [string, number, number, number][];
  synced_at: string;
}

/**
 * Mağaza sayfası (kategori · marka · blog) — mağazadaki hâli + üretilmiş taslak + ölçüm.
 *
 * `queries` üretimin dayanağı: ekranda gösteriliyor ki operatör "bu metin nereden çıktı?"
 * sorusunu sorabilsin. Boşsa üretim zayıf bağlamla çalışmış demektir.
 */
export interface NewStorePage {
  name: string;
  slug: string;
  pageTitle: string;
  metaDescription: string;
  excerpt: string;
  content: string;
  publish: boolean;
}

export interface StorePageDetail {
  team_scope?: string;
  revision?: number;
  team_conflict?: boolean;
  team_draft_conflict?: boolean;
  team_pending?: boolean;
  status: number;
  kind: string;
  remote_id: number;
  slug: string;
  name: string;
  page_title: string;
  meta_description: string;
  target_keyword: string;
  showcase_content: string | null;
  draft_page_title: string;
  draft_meta_description: string;
  draft_target_keyword: string;
  draft_showcase: string;
  draft_model: string;
  draft_at: string;
  pushed_at: string;
  published_at?: string;
  queries: string[];
  impressions: number;
  clicks: number;
}

/**
 * Bakım kontrolü satırı (açılış paneli + Ayarlar widget'ı).
 *
 * ⚠️ `off` bir hata DEĞİL: modül kapalıysa (IdeaSoft bağlanmamış) kırmızı göstermek,
 * kullanmadığı bir şey için kullanıcıyı endişelendirir.
 */
export interface HealthCheck {
  key: string;
  label: string;
  /** 'ok' | 'stale' | 'error' | 'off' */
  state: string;
  detail: string;
  /** Bu satırı düzeltecek eylem; boşsa yapılacak bir şey yok. */
  action: string;
}
export interface QueryPeriod {
  start: string;
  end: string;
  days: number;
  clicks: number;
  impressions: number;
  position: number | null;
  ctr: number | null;
}

export type QueryDayState = "final" | "provisional" | "missing" | "pending";

export interface QueryDailyObservation {
  day: string;
  state: QueryDayState;
  clicks: number | null;
  impressions: number | null;
  position: number | null;
}

export interface QueryComparison {
  event_day: string;
  page?: string;
  before: QueryPeriod | null;
  after: QueryPeriod | null;
  daily?: {
    observations: QueryDailyObservation[];
    tracked: boolean;
    canTrack: boolean;
    cached?: boolean;
    refreshFailed?: boolean;
  };
}
