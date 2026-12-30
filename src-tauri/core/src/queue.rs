//! # Bugünün iş kuyruğu — "hangi 10 şeye bugün dokunmalıyım?"
//!
//! Uygulama dokuz ekran sunuyor ve her biri kendi listesini gösteriyor. Genel Bakış soruyu
//! **araç düzeyinde** cevaplıyor ("hangi araca gideyim"); **satır düzeyinde** cevaplayan bir
//! yer yoktu. Bu modül 2.000+ aday satırdan bugünün listesini seçer.
//!
//! Veri üretmiyor — hepsi zaten var (fırsat raporu, ölçüm omurgası, feed bayrakları).
//! Buradaki tek iş **seçim**.
//!
//! ## 🔑 Sonuç saklanmıyor, istendiğinde hesaplanıyor
//!
//! `metrics.rs` ile aynı gerekçe: saklanan kuyruk, yeni analiz gelince bayatlar ve geçersiz
//! kılma mantığı gerektirir. Kalıcı olan tek şey kullanıcının **kararı** (gizleme/erteleme).
//!
//! ## Ölçümler (2026-08-07, gerçek mağaza — 279 ürün, 90 günlük GSC)
//!
//! Üç ölçüm bu modülün tasarımını doğrudan belirledi:
//!
//! 1. 🔴 **Feed bayrağı ham hâliyle %87 gürültü.** 70 bayraktan **61'i yalnızca "görseller"**.
//!    Görsel değişikliği üretilmiş meta/açıklama METNİNİ geçersiz kılmıyor; o metin hâlâ
//!    doğru. Gerçekten acil olan: **metin alanı değişmiş VE mağazaya gönderilmiş** → 9 ürün.
//!    Bkz. [`is_urgent_change`].
//! 2. 🔴 **Ham skor sıralaması amiral analizi kuyruğa hiç sokmuyor.** Ham ilk 10'da kaçak 4 ·
//!    bakım 3 · acil 3 · **kaldıraç 0** çıktı. Sebep ölçek farkı: en büyük EOL sayfası 515
//!    tıklama, en büyük fırsat 37 kaçırılan tıklama. Bkz. [`PER_BUCKET`].
//! 3. 🔴 **Aynı ürün birden çok kovada.** 12 ürün 2+ kovada (4'ü üç kovada birden); 106 ham
//!    satır → 90 benzersiz ürün. Bkz. [`dedupe`].

use serde::{Deserialize, Serialize};

/// Bir kovadan kuyruğa girebilecek en fazla madde.
///
/// 🔬 **Neden sınır var:** ham skor sırasıyla ilk 10 ölçüldüğünde liste üç kovaya saplanıyor
/// ve uygulamanın amiral analizi (GSC fırsatları) **hiç görünmüyordu** — çünkü EOL sayfaları
/// 500+ tıklama taşırken en büyük fırsat 37 kaçırılan tıklama. 3 sınırıyla ilk 10'da dört
/// kova birden temsil ediliyor.
///
/// Sabah listesi tek bir konuya saplanmamalı: beş kova beş farklı iş türü demek.
pub const PER_BUCKET: usize = 3;

/// Kuyruğun toplam uzunluğu.
///
/// ⚠️ Faz C'de 10 → 13. Yol haritasının hedefi "5–10 net aksiyon"du ve bu **bilinçli olarak
/// aşıldı**: ölçüldü (2026-08-09) ki 10 slotun tamamı doluydu (Bakım 3 · Kaçak 3 · Acil 3 ·
/// Kaldıraç 1), yani müşteri işleri ancak SEO işlerini düşürerek girebilirdi. Kullanıcı
/// kararı: *"günlük iş sayısını artırabiliriz."* Böylece CRM eklendi, SEO 10'da kaldı.
/// ⚠️ Faz İ'de 13 → 14. İçerik kovası eklendi ve mevcut kovalardan slot ÇALMAMASI için
/// toplam bir arttırıldı — aynı gerekçe Faz C'de de geçerliydi (CRM eklenince SEO 10'da
/// kalsın diye 10 → 13).
/// ⚠️ Terk edilen sepet kovasıyla 14 → 16: yeni kova mevcutlardan slot çalmasın ve sekiz
/// kovanın her biri en az iki slot bulabilsin (bkz. `yeni_kova_mevcut_slotlari_calmiyor`).
/// ⚠️ Alış fiyatı kovasıyla 16 → 18: aynı kural, dokuz kova.
/// ⚠️ 30 Ara 2026: dört SEO kovası kuyruktan çıkarıldı (`Bucket::retired`), iki satış kovası
/// eklendi. Etkin yedi kova × 3 = 21; toplam, etkin kovaların hepsi dolabilsin diye 21.
/// ⚠️ İçerik kovası "içerik fikri" olarak geri geldi (Aşama 3): sekiz kova × 3 = 24.
pub const TOTAL: usize = 24;

/// Bir olayın sonucunun kontrol edilebilmesi için gereken gün.
///
/// `metrics::WINDOW_DAYS` ile aynı: takip penceresi tamamlanmadan "sonucu incele" demek
/// kullanıcıyı boş bir ekrana göndermek olurdu.
pub const REVIEW_AFTER_DAYS: i64 = 28;

/// Feed'de değiştiğinde üretilmiş METNİ geçersiz kılan alanlar.
///
/// ⚠️ "görseller" bilinçli olarak DIŞARIDA. Ölçüm (2026-08-07): 70 feed bayrağının 61'i
/// yalnızca görsel değişikliğiydi. Görsel değişince meta açıklaması yanlış olmuyor; bu
/// bayrakları acil kovasına koymak listeyi %87 gürültüyle doldururdu.
pub const TEXT_FIELDS: &[&str] = &["ad", "açıklama", "marka", "kategori"];

/// Kuyruk maddesinin ait olduğu iş türü.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Bucket {
    /// Canlıda yanlış/bayat içerik duruyor — feed değişti ya da iş mağazaya hiç ulaşmadı.
    Urgent,
    /// GSC fırsatı: konumunun getirmesi gereken tıklamayı alamayan ürün.
    Leverage,
    /// Satışta olmayan ama trafik alan sayfa.
    Leak,
    /// Gönderimin üstünden yeterli süre geçti, sonucuna bakılabilir.
    Review,
    /// Düşüşte olanlar ve birbiriyle yarışan sayfalar.
    Upkeep,
    /// Sonraki adım tarihi gelmiş müşteri (Faz C) — kuyruğun tek insan işi.
    Contact,
    /// İçerik fikri: aranıyor ama karşılayan sayfamız yok — açılacak kategori, marka ya da blog
    /// yazısı. Önceliği aramanın ilgili olduğu ürünlerin kârı belirler (Aşama 3). Faz İ'deki eski
    /// anlamı (mevcut sayfanın metnini iyileştir) günlük kuyruktan çıkarıldı.
    Content,
    /// Sitede sepeti ya da ödeme adımını yarıda bırakmış müşteri — aranacak sıcak satış.
    Abandoned,
    /// Satılmış ama alış fiyatı bilinmeyen ürün — kâr hesabı ve hedef bu yüzden eksik kalıyor.
    Cost,
    /// Son dönemde satış getiren ama sayfası (başlık, açıklama) tamamlanmamış ürün.
    SoldPage,
    /// Arama trafiği alan ama son dönemde hiç satmayan ürün.
    NoSales,
}

impl Bucket {
    /// Görevler'den çıkarılan iş türleri (kullanıcı kararı, 30 Ara 2026): tıklama oranı ince ayarı
    /// ekibin günlük satış işi değil. Analizleri SEO ekranlarında durmaya devam eder; yalnızca
    /// günlük kuyruğa aday üretmezler. Kaçak trafik ve Acil kalır: ikisi doğrudan kaybedilen satış.
    pub fn retired(&self) -> bool {
        matches!(self, Bucket::Leverage | Bucket::Upkeep | Bucket::Review)
    }

    pub fn label(&self) -> &'static str {
        match self {
            Bucket::Urgent => "Acil",
            Bucket::Leverage => "Yüksek kaldıraç",
            Bucket::Leak => "Kaçak trafik",
            Bucket::Review => "Sonuç kontrolü",
            Bucket::Upkeep => "Bakım",
            Bucket::Contact => "Müşteri",
            Bucket::Content => "İçerik fikri",
            Bucket::Abandoned => "Terk edilen sepet",
            Bucket::Cost => "Alış fiyatı",
            Bucket::SoldPage => "Satan ürün",
            Bucket::NoSales => "Trafik var, satış yok",
        }
    }

    /// Skor ağırlığı.
    ///
    /// 🔑 Ağırlık keyfi değil, tek bir sorunun cevabı: **bu kaybın ne kadarı geri
    /// kazanılabilir ve uygulama bunu yapabilir mi?** Ekranda da bu gerekçeyle gösteriliyor
    /// ([`weight_reason`]) — yol haritasının şartı "formül kullanıcıya gösterilir".
    pub fn weight(&self) -> f64 {
        match self {
            // Kaçırılan tıklama doğrudan hedef ve meta/açıklama uygulamada üretiliyor.
            Bucket::Leverage => 1.0,
            // Kayıp gerçek ama sebebi dışsal olabilir (rakip, mevsim) — geri gelmeyebilir.
            Bucket::Upkeep => 0.8,
            // ⚠️ Tıklama gerçek, ama asıl çözüm 301 ve onu uygulama YAPAMIYOR (IdeaSoft
            // panelinden tanımlanıyor). Canonical yapabildiği için sıfır da değil.
            Bucket::Leak => 0.6,
            // Acil'de ağırlık değil taban kullanılıyor (bkz. URGENT_BASE); burada nötr.
            Bucket::Urgent => 1.0,
            // Sonuç kontrolünde "kayıp" yok, sabit bir öncelik var (bkz. REVIEW_SCORE).
            Bucket::Review => 1.0,
            // Müşteride de ağırlık değil taban kullanılıyor (bkz. CONTACT_BASE).
            Bucket::Contact => 1.0,
            // İçerik fikrinde de taban kullanılıyor (bkz. CONTENT_BASE).
            Bucket::Content => 1.0,
            // Terk edilende de ağırlık değil taban kullanılıyor (bkz. ABANDONED_BASE).
            Bucket::Abandoned => 1.0,
            // Alış fiyatında da taban kullanılıyor (bkz. COST_BASE).
            Bucket::Cost => 1.0,
            // İki satış kovasında da taban kullanılıyor (bkz. SOLD_PAGE_BASE, NO_SALES_BASE).
            Bucket::SoldPage | Bucket::NoSales => 1.0,
        }
    }

    pub fn weight_reason(&self) -> &'static str {
        match self {
            Bucket::Leverage => "kaçırılan tıklama doğrudan hedef; meta/açıklama uygulamada üretiliyor",
            Bucket::Upkeep => "kayıp gerçek ama sebebi dışsal olabilir (rakip, mevsim)",
            Bucket::Leak => "tıklama gerçek, ama asıl çözüm 301 ve onu uygulama yapamıyor",
            Bucket::Urgent => "tıklaması düşük olsa da canlıda yanlış içerik duruyor",
            Bucket::Review => "kayıp değil, zamanı gelmiş bir kontrol",
            Bucket::Contact => "bekleyen insan bozulabilir bir iştir — sayfa bir gün beklemekle kaybetmez",
            Bucket::Content => "aranıyor ama karşılayan sayfa yok; ilgili ürünler kâr getiriyorsa sayfa satışa döner",
            Bucket::Abandoned => "müşteri almaya niyetlenmiş; arama gecikirse satış soğur",
            Bucket::Cost => "satış gerçekleşmiş ama kârı ölçülemiyor; hedef eksik görünür",
            Bucket::SoldPage => "ürün zaten satıyor; sayfası tamamlanırsa aynı trafik daha çok satar",
            Bucket::NoSales => "ziyaretçi geliyor ama almıyor; sorun fiyatta, stokta ya da sayfada",
        }
    }

    /// 🔑 Bu kovanın kanıtı **GSC'den** mi geliyor — yani sonucu haftalarca görünmüyor mu?
    ///
    /// Acil ve sonuç kontrolü canlı veritabanından besleniyor: feed bugün değiştiyse bugün
    /// bilinir. Kaldıraç · kaçak · bakım ise 90 günlük GSC penceresine bakıyor; dün yapılan
    /// bir düzeltme o ortalamayı kıpırdatamaz. Bkz. [`drop_in_flight`].
    pub fn evidence_lags(&self) -> bool {
        // ⚠️ İçerik de GSC kaynaklı: bugün gönderilen metin 90 günlük ortalamayı yarın
        // kıpırdatmaz. Uçuş süzgeci (bkz. `drop_in_flight`) bu kovada da geçerli olmalı,
        // yoksa "yapıldı" denen madde bir sonraki analizde geri gelir.
        matches!(self, Bucket::Leverage | Bucket::Leak | Bucket::Upkeep | Bucket::Content)
    }
}

/// Acil maddelerin sabit tabanı.
///
/// Tıklaması sıfır olan bir ürünün canlıda yanlış içerikle durması yine de iştir; saf
/// tıklama skoru bu maddeleri kuyruğun dibine atardı.
pub const URGENT_BASE: f64 = 40.0;

/// Sonuç kontrolü maddelerinin sabit skoru — tıklama cinsinden bir "kayıp" taşımıyorlar.
pub const REVIEW_SCORE: f64 = 30.0;

/// Sonraki adımı gelmiş müşterinin tabanı — [`URGENT_BASE`] ile **aynı**, tesadüf değil.
///
/// İkisi de "canlıda çözülmemiş bir şey duruyor" sınıfı. Farkı gecikme taşıyor: bekleyen
/// insan **bozulabilir** bir iştir, dönülmezse iş rakibe gider; bir sayfa bir gün beklemekle
/// hiçbir şey kaybetmez.
pub const CONTACT_BASE: f64 = 40.0;

/// Gecikmenin skora ekleyebileceği en fazla puan.
///
/// ⚠️ Tavan olmasaydı bir yıl unutulan tek kişi (365 puan) kuyruğun tepesine çakılır, kova
/// sınırı da onu düşüremezdi — [`PER_BUCKET`] sayıyı sınırlıyor, sırayı değil.
pub const CONTACT_OVERDUE_CAP: f64 = 30.0;

/// Terk edilen sepetin tabanı — müşteriyle aynı sınıf: bekleyen insan.
pub const ABANDONED_BASE: f64 = 40.0;
/// Sepet tutarının skora katkısı: her bu kadar TL bir puan.
pub const ABANDONED_TL_PER_POINT: f64 = 2_000.0;
/// Tutarın ekleyebileceği en fazla puan; tek büyük sepet listeyi ele geçirmesin.
pub const ABANDONED_AMOUNT_CAP: f64 = 30.0;

/// Alış fiyatı eksik ürünün tabanı — veri bakımı: insan bekleyen işlerin (müşteri, sepet) altında.
pub const COST_BASE: f64 = 20.0;
/// Ürünün son dönemdeki satış geliri skora katkı yapar: her bu kadar TL bir puan.
pub const COST_TL_PER_POINT: f64 = 10_000.0;
/// Gelirin ekleyebileceği en fazla puan.
pub const COST_AMOUNT_CAP: f64 = 15.0;

/// Satan ama sayfası eksik ürünün tabanı ve gelir katkısı (her 10.000 TL bir puan, en çok 15).
pub const SOLD_PAGE_BASE: f64 = 25.0;
/// Trafik alıp satmayan ürünün tabanı ve tıklama katkısı (her 10 tıklama bir puan, en çok 20).
pub const NO_SALES_BASE: f64 = 15.0;
pub const NO_SALES_CLICKS_PER_POINT: f64 = 10.0;
pub const NO_SALES_CLICK_CAP: f64 = 20.0;

/// İçerik fikrinin tabanı — acele gerektirmeyen yatırım işi: satış ve ürün işlerinin altında.
pub const CONTENT_BASE: f64 = 15.0;
/// Aramanın ilgili olduğu ürünlerin dönem kârı skora katkı yapar: her bu kadar USD bir puan.
pub const CONTENT_USD_PER_POINT: f64 = 100.0;
/// Kârın ekleyebileceği en fazla puan.
pub const CONTENT_PROFIT_CAP: f64 = 20.0;

/// Kuyruk maddesinin kimliği. Ürün maddeleri sku, EOL maddeleri slug, müşteri maddeleri
/// kişi kimliği taşır.
///
/// ⚠️ EOL satırlarında **sku YOK** (rapor yalnızca slug/url veriyor, ölçüldü) — bu yüzden
/// kaçak maddeleri ürün maddeleriyle tekilleştirilemiyor, ayrı kimlik uzayında duruyorlar.
///
/// ⚠️ `Contact` sayı değil **metin** taşıyor: kalıcı taraf (`queue_dismissals.ref`) TEXT ve
/// karşılaştırmalar orada metin olarak yapılıyor. `i64` tutup her sınırda dönüştürmek, iki
/// temsil arasında sessiz uyuşmazlık üretecek bir yer daha açardı.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "kind", content = "ref")]
pub enum ItemRef {
    Product(String),
    Page(String),
    Contact(String),
    /// İçerik açığı maddesi **sorguyu** taşıyor, sayfayı değil.
    ///
    /// 🔴 Sebebi ölçüldü: aynı sayfa birden çok sorguda açık veriyor (*firewall cihazı* hem
    /// ürün hem kategori sayfasıyla sıralanıyor) ve aynı sorgu birden çok sayfayla çıkıyor.
    /// Kimliği sayfaya bağlasaydık farklı işler tek maddeye çökerdi; sorguya bağlayınca
    /// "hangi aramada sorun var" sorusu kuyrukta da cevaplı kalıyor.
    Query(String),
    /// Terk edilen kayıt: `order:<oturum>` ya da `cart:<oturum>`.
    Cart(String),
    /// Alış fiyatı eksik ürün: stok kodu. `Product` ile ayrı kimlik uzayı — aynı ürünün SEO işi
    /// ile alış fiyatı işi birbirini tamamlandı saymasın.
    Cost(String),
}

impl ItemRef {
    pub fn key(&self) -> &str {
        match self {
            ItemRef::Product(s) | ItemRef::Page(s) | ItemRef::Contact(s) | ItemRef::Query(s) | ItemRef::Cart(s) | ItemRef::Cost(s) => s,
        }
    }
}

/// Kuyruğa aday bir iş.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Candidate {
    pub reference: ItemRef,
    pub bucket: Bucket,
    /// Ekranda görünen ad (ürün adı veya sayfa slug'ı).
    pub title: String,
    /// Tek cümlelik gerekçe — **gerçek bir metrikten** türemeli (yol haritasının şartı).
    pub reason: String,
    /// Skoru süren tıklama değeri. Acil ve sonuç kovalarında 0 olabilir.
    pub clicks: f64,
    /// Maddeyi açacak ekran (`store.focus` bunu kullanıyor).
    pub page: String,
    /// Odaklanacak satırın kimliği — araç ekranındaki `TableRow.id` ile aynı olmalı.
    pub focus_id: String,
    /// Önerilen eylemin süresi (dakika).
    pub minutes: u32,
    /// Bu süre **ölçüldü mü**, yoksa elle yazılmış tahmin mi (Faz S).
    pub minutes_measured: bool,
}

/// Seçilmiş, tekilleştirilmiş ve skorlanmış kuyruk maddesi.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QueueItem {
    pub reference: ItemRef,
    pub bucket: Bucket,
    pub title: String,
    pub reason: String,
    pub clicks: f64,
    pub score: f64,
    pub page: String,
    pub focus_id: String,
    pub minutes: u32,
    /// Süre **ölçüldü mü**? `false` ise elle yazılmış tahmin.
    ///
    /// Faz S öncesinde hepsi tahmindi; artık odak seansı kova başına ≥5 ölçüm biriktirince
    /// medyan devralıyor. Ekran ikisini ayırt ediyor: "≈2 dk" ↔ "2 dk · ölçüldü".
    #[serde(default)]
    pub minutes_measured: bool,
    /// Aynı ürünün diğer kovalardaki sebepleri ("düşüşte", "feed değişti").
    /// Ölçüm: 12 ürün 2+ kovada, 4'ü üç kovada birden.
    pub also: Vec<String>,
    /// Bugün "yapıldı" işaretlendi mi.
    ///
    /// 🔴 **Saha geri bildirimi (2026-08-08):** işaretlenen madde listeden ANINDA
    /// düşüyordu ve yerine 11. aday geliyordu — sayaç hep 10'da kalıyor, gün bitmiyordu
    /// (*"bu mantık ile günlük iş hiç bitmez"*). Artık madde **yerinde kalıyor**, üstü
    /// çizili görünüyor ve ilerleme sayılabiliyor: günün listesi sabit, işledikçe doluyor.
    #[serde(default)]
    pub done: bool,
}

/// Feed değişikliği üretilmiş METNİ geçersiz kılıyor mu?
///
/// Yalnızca [`TEXT_FIELDS`] sayılıyor; "görseller" gürültü (ölçüm modül başlığında).
pub fn is_urgent_change(changed_fields: &str) -> bool {
    changed_fields
        .split(',')
        .map(|f| f.trim())
        .any(|f| TEXT_FIELDS.contains(&f))
}

/// Ölçümü **uçuşta** olan işleri kanıtı geciken kovalardan düşürür.
///
/// ## 🔴 Neden gerekti (saha geri bildirimi, 2026-08-09)
///
/// "Yapıldı" işareti analiz damgasına bağlıydı: analizi yeniden çalıştırınca düşüyordu. Gerekçe
/// makuldü — *"iş işe yaradıysa madde yeni raporda çıkmaz, yaramadıysa geri gelmeli"*. Ama
/// **kanıtın gelme süresini hesaba katmıyordu.**
///
/// Ölçüm: `NB.LEN.21SR006RTX` 7 Ağustos'ta mağazaya gönderildi, 8'inde "yapıldı" işaretlendi,
/// 9'unda analiz yenilenince **bakım kovasında geri geldi**. Gelmemesi de mümkün değildi: GSC
/// 90 günlük pencereye bakıyor, iki günlük bir düzeltme o ortalamayı kıpırdatamaz. Kullanıcının
/// cümlesi: *"28 gün beklersem kalan işi tamamlamaya ömrüm yetmez"*.
///
/// Bu yüzden: bir referans için mağazaya ulaşan bir iş yapıldıysa ve üstünden
/// [`REVIEW_AFTER_DAYS`] geçmediyse, o referans **kanıtı geciken kovalarda** yeniden iş
/// çıkarmaz. Kaybolmuyor: 28. günde **sonuç kontrolü** kovası onu kendiliğinden geri getiriyor
/// — Faz Ö'nün omurgası tam bunun için var.
///
/// ⚠️ Acil kovası bilinçli olarak DIŞARIDA: kanıtı GSC değil, canlı feed. Dün gönderdiğiniz
/// üründe bugün metin değiştiyse bu bugün bilinen bir gerçek ve iş gerçekten acil.
pub fn drop_in_flight(
    cands: Vec<Candidate>,
    in_flight: &std::collections::HashSet<ItemRef>,
) -> Vec<Candidate> {
    cands
        .into_iter()
        .filter(|c| !c.bucket.evidence_lags() || !in_flight.contains(&c.reference))
        .collect()
}

/// Bir adayın skoru.
pub fn score(c: &Candidate) -> f64 {
    match c.bucket {
        Bucket::Urgent => URGENT_BASE + c.clicks,
        Bucket::Review => REVIEW_SCORE,
        // ⚠️ Müşteride `clicks` alanı **gecikme günü** taşıyor — tıklama değil. Alan adı
        // kuyruğun SEO geçmişinden geliyor; kova bazında ne anlama geldiği burada belli.
        Bucket::Contact => CONTACT_BASE + c.clicks.clamp(0.0, CONTACT_OVERDUE_CAP),
        // ⚠️ Terk edilende `clicks` alanı **sepet tutarını (TL)** taşıyor.
        Bucket::Abandoned => ABANDONED_BASE + (c.clicks / ABANDONED_TL_PER_POINT).clamp(0.0, ABANDONED_AMOUNT_CAP),
        // ⚠️ Alış fiyatında `clicks` alanı ürünün **satış gelirini (TL)** taşıyor.
        Bucket::Cost => COST_BASE + (c.clicks / COST_TL_PER_POINT).clamp(0.0, COST_AMOUNT_CAP),
        // ⚠️ `clicks`: Satan üründe **satış geliri (TL)**, satmayanda gerçekten **tıklama**.
        Bucket::SoldPage => SOLD_PAGE_BASE + (c.clicks / COST_TL_PER_POINT).clamp(0.0, COST_AMOUNT_CAP),
        Bucket::NoSales => NO_SALES_BASE + (c.clicks / NO_SALES_CLICKS_PER_POINT).clamp(0.0, NO_SALES_CLICK_CAP),
        // ⚠️ İçerik fikrinde `clicks` alanı ilgili ürünlerin **kârını (USD)** taşıyor.
        Bucket::Content => CONTENT_BASE + (c.clicks / CONTENT_USD_PER_POINT).clamp(0.0, CONTENT_PROFIT_CAP),
        b => c.clicks * b.weight(),
    }
}

/// Aynı kimliği taşıyan adayları tek maddede birleştirir.
///
/// En yüksek skorlu sebep başlık olur; diğerleri `also`ya düşer. Kuyruk aynı ürünü üç kez
/// söylemez (ölçüm: 106 ham satır → 90 benzersiz).
pub fn dedupe(mut cands: Vec<Candidate>) -> Vec<QueueItem> {
    // Kararlı sıra: önce skor, eşitlikte kimlik — aynı veriyle her çalıştırmada aynı kuyruk.
    cands.sort_by(|a, b| {
        score(b)
            .partial_cmp(&score(a))
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.reference.key().cmp(b.reference.key()))
    });

    let mut out: Vec<QueueItem> = Vec::new();
    for c in cands {
        if let Some(existing) = out.iter_mut().find(|q| q.reference == c.reference) {
            // Aynı kovadan ikinci bir sebep varsa da yazılıyor: "ayrıca düşüşte" bilgisi
            // kullanıcı için değerli, kova adı değil sebep cümlesi taşınıyor.
            existing.also.push(c.reason);
            continue;
        }
        let s = score(&c);
        out.push(QueueItem {
            reference: c.reference,
            bucket: c.bucket,
            title: c.title,
            reason: c.reason,
            clicks: c.clicks,
            score: s,
            page: c.page,
            focus_id: c.focus_id,
            minutes: c.minutes,
            minutes_measured: c.minutes_measured,
            also: Vec::new(),
            done: false,
        });
    }
    out
}

/// Kuyruğu seçer: tekilleştir → kova başına [`PER_BUCKET`] → en fazla [`TOTAL`].
///
/// ⚠️ Kova sınırı **doldurulamazsa kalan yer boş bırakılmaz**: sınıra takılmayan kovalardan
/// devam edilir. Aksi halde iki kovası boş bir mağazada kuyruk 6 maddede kalırdı.
pub fn pick(cands: Vec<Candidate>) -> Vec<QueueItem> {
    pick_within(cands, PER_BUCKET, TOTAL)
}

/// Ekip havuzunda bir kovadan en çok kaç aday alınır (bkz. [`pick_pool`]).
pub const POOL_PER_BUCKET: usize = 40;
/// Ekip havuzunun üst sınırı: birkaç kişiye günlük pay çıkaracak kadar geniş, sunucuya tek
/// istekte gönderilebilecek kadar dar.
pub const POOL_TOTAL: usize = 200;

/// Ekip için aday havuzu: işler kişilere dağıtılacağı için tek kişilik kuyruktan geniştir.
///
/// Günlük sayıyı ve çeşitliliği burası değil dağıtım belirler: her üye bu havuzdan rolüne
/// uyan işleri kendi günlük sayısı kadar alır. [`PER_BUCKET`] tek kişinin gününü çeşitli
/// tutmak içindi; havuzda aynı sınır satış rolündeki üyeye en çok altı iş bırakırdı.
pub fn pick_pool(cands: Vec<Candidate>) -> Vec<QueueItem> {
    pick_within(cands, POOL_PER_BUCKET, POOL_TOTAL)
}

fn pick_within(cands: Vec<Candidate>, per_bucket: usize, total: usize) -> Vec<QueueItem> {
    let items = dedupe(cands);
    let mut counts: Vec<(Bucket, usize)> = Vec::new();
    let mut out: Vec<QueueItem> = Vec::new();
    let mut artan: Vec<QueueItem> = Vec::new();

    for it in items {
        let n = counts
            .iter_mut()
            .find(|(b, _)| *b == it.bucket)
            .map(|(_, n)| n)
            .map(|n| {
                *n += 1;
                *n
            })
            .unwrap_or_else(|| {
                counts.push((it.bucket, 1));
                1
            });
        if n <= per_bucket && out.len() < total {
            out.push(it);
        } else {
            artan.push(it);
        }
    }
    // Sınır yüzünden yer kaldıysa artanla tamamla — kuyruk kısa kalmasın.
    for it in artan {
        if out.len() >= total {
            break;
        }
        out.push(it);
    }
    out
}

/// Bir kovanın süresinin **ölçülmüş** sayılabilmesi için gereken en az örnek.
///
/// 🔬 Neden bir eşik var: tek bir seans ölçümü temsil etmiyor. Kullanıcı ilk işte telefona
/// bakmış olabilir, ikincide akışa girmiş olabilir. 5 örnek, medyanın uç değerlerden
/// etkilenmemesi için gereken en küçük makul sayı (3'te iki uzun ölçüm medyanı taşır).
pub const MIN_SAMPLES: usize = 5;

/// Ölçülen sürelerden kova süresi — **medyan**, ortalama değil.
///
/// ⚠️ Ortalama kullanılmıyor: kullanıcı bir işin ortasında çay tazeleyip 40 dakika sonra
/// dönerse ortalama uçar, medyan dayanır. Bu ölçüm duvar saati süresi olduğu için böyle
/// kesintiler kural, istisna değil.
///
/// `None` dönüyorsa henüz ölçüm yok demektir; çağıran elle yazılmış tahmini kullanır ve
/// ekran bunu "≈2 dk" (tahmin) ↔ "2 dk · ölçüldü" diye ayırt eder.
///
/// ⚠️ Çağıran YALNIZCA tamamlanmış işlerin sürelerini vermeli: atlanan bir iş "ne kadar
/// sürdüğü" bilgisi taşımıyor, listeye girerse süreyi olduğundan kısa gösterir.
/// ♻️ Medyan kuralı `stats::median_sample`te — Faz C'de temas aralığı için ikinci bir
/// çağıran çıkınca gövde paylaşıldı. Buradaki tek özel iş: **en az 1 dakika**.
pub fn calibrated_minutes(samples: &[f64]) -> Option<u32> {
    // "0 dk" bir iş için anlamsız bir vaat olurdu.
    crate::stats::median_sample(samples, MIN_SAMPLES).map(|m| m.round().max(1.0) as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn aday(r: &str, b: Bucket, clicks: f64) -> Candidate {
        Candidate {
            reference: ItemRef::Product(r.into()),
            bucket: b,
            title: r.into(),
            reason: format!("{} sebebi", b.label()),
            clicks,
            page: "products".into(),
            focus_id: r.into(),
            minutes: 2,
            minutes_measured: false,
        }
    }

    /// 🔴 Saha hatası (2026-08-09): yapılan iş, analiz yenilenince kuyruğa geri geliyordu.
    /// Gerçek örnek `NB.LEN.21SR006RTX` — 7'sinde gönderildi, 9'unda "bakım" kovasında çıktı.
    #[test]
    fn olcumu_ucusta_olan_is_kaniti_geciken_kovalarda_geri_gelmiyor() {
        let uctakiler: std::collections::HashSet<ItemRef> =
            [ItemRef::Product("NB.LEN.21SR006RTX".into())].into_iter().collect();

        let kalanlar = drop_in_flight(
            vec![
                aday("NB.LEN.21SR006RTX", Bucket::Upkeep, 30.0),
                aday("NB.LEN.21SR006RTX", Bucket::Leverage, 40.0),
                aday("BASKA.SKU", Bucket::Leverage, 10.0),
            ],
            &uctakiler,
        );
        let kimlikler: Vec<&str> = kalanlar.iter().map(|c| c.reference.key()).collect();
        assert_eq!(kimlikler, vec!["BASKA.SKU"], "iki GSC kovası da susmalı");
    }

    /// ⚠️ İki kova bilinçli olarak muaf — susturmak zararlı olurdu.
    #[test]
    fn acil_ve_sonuc_kontrolu_ucus_suresinden_etkilenmiyor() {
        let uctakiler: std::collections::HashSet<ItemRef> =
            [ItemRef::Product("SKU".into())].into_iter().collect();

        // Acil: kanıtı GSC değil, canlı feed. Dün gönderilen üründe bugün metin değiştiyse
        // bu bugün bilinen bir gerçek.
        // Sonuç kontrolü: maddeyi 28. günde geri getirecek olan kova; susturmak onu
        // sonsuza dek görünmez yapardı.
        let kalanlar = drop_in_flight(
            vec![aday("SKU", Bucket::Urgent, 0.0), aday("SKU", Bucket::Review, 0.0)],
            &uctakiler,
        );
        assert_eq!(kalanlar.len(), 2);
    }

    #[test]
    fn kanit_gecikmesi_yalnizca_gsc_kovalarinda() {
        assert!(Bucket::Leverage.evidence_lags());
        assert!(Bucket::Leak.evidence_lags());
        assert!(Bucket::Upkeep.evidence_lags());
        assert!(!Bucket::Urgent.evidence_lags());
        assert!(!Bucket::Review.evidence_lags());
    }

    #[test]
    fn kalibrasyon_yeterli_ornek_yoksa_olcum_saymiyor() {
        // 4 örnek MIN_SAMPLES'ın altında: tahmin yerinde kalmalı.
        assert_eq!(calibrated_minutes(&[3.0, 4.0, 5.0, 6.0]), None);
        assert_eq!(calibrated_minutes(&[]), None);
        assert_eq!(calibrated_minutes(&[2.0, 2.0, 2.0, 2.0, 2.0]), Some(2));
    }

    #[test]
    fn kalibrasyon_medyan_kullaniyor_tek_uc_deger_bozmuyor() {
        // 🔬 Asıl korunan davranış: kullanıcı bir işin ortasında 40 dakika ara verdi.
        // Ortalama 11 derdi (yanlış); medyan 4 diyor (doğru).
        let ornekler = [3.0, 4.0, 4.0, 5.0, 40.0];
        assert_eq!(calibrated_minutes(&ornekler), Some(4));
        let ortalama: f64 = ornekler.iter().sum::<f64>() / ornekler.len() as f64;
        assert!(ortalama > 10.0, "ortalama gerçekten sapıyor: {ortalama}");
    }

    #[test]
    fn kalibrasyon_cift_sayida_ornekte_ortadaki_ikinin_ortasi() {
        assert_eq!(calibrated_minutes(&[2.0, 3.0, 5.0, 7.0, 9.0, 11.0]), Some(6));
    }

    #[test]
    fn kalibrasyon_sifira_yuvarlanmiyor() {
        // Çok hızlı işler bile "0 dk" demez — kullanıcıya anlamsız bir vaat olurdu.
        assert_eq!(calibrated_minutes(&[0.1, 0.2, 0.2, 0.3, 0.4]), Some(1));
    }

    #[test]
    fn gorsel_degisikligi_acil_degil_metin_degisikligi_acil() {
        // 🔬 Ölçüm: 70 feed bayrağının 61'i yalnızca görsel. Bunlar acil kovasına girerse
        // sabah listesi %87 gürültü olur.
        assert!(!is_urgent_change("görseller"));
        assert!(is_urgent_change("açıklama"));
        assert!(is_urgent_change("marka, görseller"));
        assert!(is_urgent_change("ad, açıklama"));
        assert!(!is_urgent_change(""));
    }

    #[test]
    fn agirliklar_kovaya_gore_carpiliyor() {
        assert_eq!(score(&aday("a", Bucket::Leverage, 37.0)), 37.0);
        assert!((score(&aday("b", Bucket::Upkeep, 100.0)) - 80.0).abs() < 1e-9);
        assert!((score(&aday("c", Bucket::Leak, 515.0)) - 309.0).abs() < 1e-9);
        // Acil: taban + tıklama. Tıklaması olmayan bir ürün de kuyruğa girebilmeli.
        assert_eq!(score(&aday("d", Bucket::Urgent, 0.0)), URGENT_BASE);
        assert_eq!(score(&aday("e", Bucket::Urgent, 17.0)), URGENT_BASE + 17.0);
        // Sonuç kontrolü tıklama taşımıyor; sabit.
        assert_eq!(score(&aday("f", Bucket::Review, 0.0)), REVIEW_SCORE);
    }

    #[test]
    fn ayni_urun_kuyruga_bir_kez_giriyor() {
        // 🔬 Ölçüm: 12 ürün 2+ kovada, 4'ü üç kovada birden.
        let q = dedupe(vec![
            aday("SKU1", Bucket::Upkeep, 100.0),  // skor 80
            aday("SKU1", Bucket::Leverage, 30.0), // skor 30
            aday("SKU1", Bucket::Urgent, 5.0),    // skor 45
            aday("SKU2", Bucket::Leverage, 10.0),
        ]);
        assert_eq!(q.len(), 2, "aynı ürün birden fazla kez girmiş");
        let ilk = &q[0];
        assert_eq!(ilk.reference, ItemRef::Product("SKU1".into()));
        // En yüksek skorlu sebep başlık olmalı (bakım 80 > acil 45 > kaldıraç 30).
        assert_eq!(ilk.bucket, Bucket::Upkeep);
        assert_eq!(ilk.also.len(), 2, "diğer sebepler taşınmamış");
    }

    #[test]
    fn urun_ve_sayfa_kimlikleri_karismaz() {
        // EOL satırında sku yok; aynı metin bir ürün sku'suyla çakışsa bile ayrı madde.
        let mut a = aday("X", Bucket::Leak, 50.0);
        a.reference = ItemRef::Page("X".into());
        let q = dedupe(vec![a, aday("X", Bucket::Leverage, 20.0)]);
        assert_eq!(q.len(), 2);
    }

    #[test]
    fn kova_basina_sinir_uygulaniyor() {
        let mut c = Vec::new();
        for i in 0..8 {
            c.push(aday(&format!("L{i}"), Bucket::Leak, 500.0 - i as f64));
        }
        for i in 0..2 {
            c.push(aday(&format!("F{i}"), Bucket::Leverage, 30.0 - i as f64));
        }
        let q = pick(c);
        let kacak = q.iter().filter(|x| x.bucket == Bucket::Leak).count();
        // ⚠️ Sınır 3; ama kuyruk 10'a tamamlanacağı için artanlar geri dönüyor.
        // Önemli olan İLK sıraların çeşitli olması:
        assert_eq!(
            q[..5].iter().filter(|x| x.bucket == Bucket::Leak).count(),
            3,
            "ilk beşte bir kova sınırı aşmış"
        );
        assert!(q[..5].iter().any(|x| x.bucket == Bucket::Leverage), "kaldıraç ilk beşe girmemiş");
        assert_eq!(q.len(), 10);
        assert_eq!(kacak, 8, "artanlar kuyruğu tamamlamamış");
    }

    #[test]
    fn kuyruk_toplam_siniri_asmaz() {
        let c: Vec<_> = (0..40)
            .map(|i| aday(&format!("S{i}"), Bucket::Leverage, 100.0 - i as f64))
            .collect();
        assert_eq!(pick(c).len(), TOTAL);
    }

    #[test]
    fn ekip_havuzu_tek_kisilik_kuyruktan_genis() {
        // Satış rolündeki üyeye tek kovadan günlük sayısı kadar iş çıkabilmeli.
        let c: Vec<_> = (0..60)
            .map(|i| aday(&format!("S{i}"), Bucket::Leverage, 100.0 - i as f64))
            .collect();
        let havuz = pick_pool(c);
        assert_eq!(havuz.len(), 60);
        assert!(havuz.windows(2).all(|w| w[0].score >= w[1].score), "havuz değer sırasında değil");
    }

    #[test]
    fn bos_girdi_cokmez() {
        assert!(pick(Vec::new()).is_empty());
        assert!(dedupe(Vec::new()).is_empty());
    }

    #[test]
    fn ayni_veri_ayni_kuyrugu_uretiyor() {
        // Skor eşitliğinde kimliğe göre kararlı sıra — kuyruk her açılışta zıplamasın.
        let yap = || {
            vec![
                aday("B", Bucket::Leverage, 10.0),
                aday("A", Bucket::Leverage, 10.0),
                aday("C", Bucket::Leverage, 10.0),
            ]
        };
        let bir: Vec<_> = pick(yap()).iter().map(|q| q.title.clone()).collect();
        let iki: Vec<_> = pick(yap()).iter().map(|q| q.title.clone()).collect();
        assert_eq!(bir, iki);
        assert_eq!(bir, vec!["A", "B", "C"]);
    }

    // ===================== İçerik kovası (Faz İ) =====================

    /// 🔴 İçerik kanıtı da GSC'den geliyor: bugün gönderilen metin 90 günlük ortalamayı
    /// yarın kıpırdatmaz. Uçuş süzgeci bu kovada da geçerli olmalı, yoksa "yapıldı" denen
    /// madde bir sonraki analizde geri gelir — 0b1'de düzeltilen hatanın aynısı.
    #[test]
    fn icerik_kovasi_ucus_suzgecine_tabi() {
        assert!(Bucket::Content.evidence_lags());
        let mut ucusta = std::collections::HashSet::new();
        ucusta.insert(ItemRef::Query("access point".into()));

        let adaylar = vec![
            Candidate {
                reference: ItemRef::Query("access point".into()),
                bucket: Bucket::Content,
                title: "access point".into(),
                reason: "x".into(),
                clicks: 171.0,
                page: "contentgap".into(),
                focus_id: "a".into(),
                minutes: 12,
                minutes_measured: false,
            },
            Candidate {
                reference: ItemRef::Query("firewall cihazı".into()),
                bucket: Bucket::Content,
                title: "firewall cihazı".into(),
                reason: "x".into(),
                clicks: 25.0,
                page: "contentgap".into(),
                focus_id: "b".into(),
                minutes: 12,
                minutes_measured: false,
            },
        ];
        let kalan = drop_in_flight(adaylar, &ucusta);
        assert_eq!(kalan.len(), 1, "ölçümü uçuşta olan madde düşmeli");
        assert_eq!(kalan[0].reference.key(), "firewall cihazı");
    }

    /// Sorgu kimliği sayfadan AYRI bir uzayda: aynı metin hem ürün sku'su hem sorgu olabilir
    /// ve tekilleştirme bunları karıştırmamalı.
    #[test]
    fn sorgu_kimligi_ayri_uzayda() {
        let a = ItemRef::Query("x".into());
        let b = ItemRef::Product("x".into());
        assert_ne!(a, b, "aynı metin farklı türde aynı madde değildir");
        assert_eq!(a.key(), "x");
        let mut set = std::collections::HashSet::new();
        set.insert(a);
        assert!(!set.contains(&b));
    }

    /// Terk edilen sepette skor tabandan başlar, tutarla artar ve tavanda durur.
    #[test]
    fn terk_edilen_skoru_tutarla_artar_ve_tavanda_durur() {
        let aday = |tutar: f64| Candidate {
            reference: ItemRef::Cart("order:abc".into()),
            bucket: Bucket::Abandoned,
            title: "Ali".into(),
            reason: String::new(),
            clicks: tutar,
            page: "sales".into(),
            focus_id: "order:abc".into(),
            minutes: 5,
            minutes_measured: false,
        };
        assert_eq!(score(&aday(0.0)), ABANDONED_BASE);
        assert_eq!(score(&aday(20_000.0)), ABANDONED_BASE + 10.0);
        assert_eq!(score(&aday(5_000_000.0)), ABANDONED_BASE + ABANDONED_AMOUNT_CAP);
        assert!(!Bucket::Abandoned.evidence_lags(), "terk edilen iş GSC'ye bağlı değil");
        assert_ne!(ItemRef::Cart("x".into()), ItemRef::Contact("x".into()));
    }

    /// Kova sayısı arttıkça toplam da artmalı: yeni kova mevcutlardan slot ÇALMAMALI.
    /// (Faz C'de aynı karar verildi: CRM eklenince SEO 10'da kalsın diye 10 → 13.)
    #[test]
    fn yeni_kova_mevcut_slotlari_calmiyor() {
        let kovalar = [
            Bucket::Urgent, Bucket::Leverage, Bucket::Leak,
            Bucket::Review, Bucket::Upkeep, Bucket::Contact, Bucket::Content, Bucket::Abandoned, Bucket::Cost,
            Bucket::SoldPage, Bucket::NoSales,
        ];
        let kovalar: Vec<Bucket> = kovalar.into_iter().filter(|kova| !kova.retired()).collect();
        assert!(
            TOTAL >= kovalar.len() * 2,
            "her kova en az iki slot bulabilmeli: TOTAL={TOTAL}, kova={}",
            kovalar.len()
        );
        // Etiketler benzersiz olmalı — ekranda iki kova aynı adla görünemez.
        let mut adlar: Vec<&str> = kovalar.iter().map(|b| b.label()).collect();
        adlar.sort_unstable();
        let n = adlar.len();
        adlar.dedup();
        assert_eq!(adlar.len(), n, "kova etiketleri benzersiz olmalı");
    }
}
