//! Google Search Console fırsat analizi ve EOL halef önerisi.
//!
//! ⚠️ `OpportunityReport` DB'ye serialize ediliyor → yeni alanlar `#[serde(default)]`
//! taşımalı, yoksa eski önbelleği olan kurulumlarda ekran düşer (v0.5.9 saha hatası).

use super::*;

#[derive(Serialize, serde::Deserialize)]
pub struct InvisibleProduct {
    pub sku: String,
    pub name: String,
    pub url: String,
}

/// ⚠️ **Deserialize + `serde(default)` zorunlu.** Bu yapı önbelleğe (`opportunity_json`)
/// yazılıyor ve sonraki sürümlerde yeni alanlar ekleniyor. Önbellek eski sürümden kalmışsa
/// yeni alanlar JSON'da YOKTUR; varsayılan verilmezse ya çözümleme başarısız olur ya da
/// ön yüze eksik nesne gider ve arayüz çöker.
///
/// v0.5.8'de tam bu oldu: `eol` alanı eklendi, eski önbellekte yoktu, ön yüz
/// `report.eol.length` deyince Fırsatlar ekranı bomboş açıldı. Alan eklerken burayı unutma.
#[derive(Serialize, serde::Deserialize)]
#[serde(default)]
pub struct OpportunityReport {
    pub analyzed_at: String,
    pub days: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub performance: Option<ReportPerformance>,
    /// Kaçırılan tıklamaya göre azalan sıralı.
    pub opportunities: Vec<opportunity::Opportunity>,
    /// GSC'de hiç satırı olmayan ürünler — farklı bir iş (indeksleme/görünürlük),
    /// meta üretimiyle çözülmediği için ayrı listede.
    pub invisible: Vec<InvisibleProduct>,
    pub total_products: usize,
    /// GSC verisiyle eşleşen ürün sayısı — eşleşme düşükse sorun URL biçimindedir.
    pub matched: usize,
    /// **Satışta olmayan ama trafik alan sayfalar** (en çok tıklama alan başta).
    /// Ölçüm: bu sitede ürün trafiğinin %69'u buraya gidiyor.
    pub eol: Vec<opportunity::EolPage>,
    /// EOL sayfaların toplam tıklaması — fırsat listesiyle kıyaslanabilsin diye.
    pub eol_clicks: f64,
    /// 4–20. sıradaki sorgular — "ne yazmalıyım" katmanı. Kaçırılan tıklamaya göre sıralı.
    pub striking: Vec<opportunity::QueryOpportunity>,
    /// Aynı sorguda yarışan kendi sayfalarımız. Tespit var, birleştirme kararı operatörde.
    pub cannibalization: Vec<opportunity::Cannibalization>,
    /// Önceki döneme göre gerileyen sayfalar — kaybedilen tıklamaya göre sıralı.
    pub decay: Vec<opportunity::Decay>,
    /// **İçerik açığı** (Faz İ): sıralanan sayfanın tipi sorgunun niyetini karşılamıyor.
    /// ⚠️ `serde(default)`: eski önbellekte bu alanlar YOK.
    #[serde(default)]
    pub content_gaps: Vec<content_gap::ContentGap>,
    /// Kovalanmayacak sorgular — kuyruğa girmiyorlar ama kullanıcı gerekçesini görsün.
    #[serde(default)]
    pub navigational: Vec<content_gap::Navigational>,
    /// GSC'de satırı olan **bütün** ürünlerin trafiği — fırsat olsun olmasın.
    /// `opportunities` yalnızca tıklama oranı düşük ürünleri tutuyor; satışla karşılaştırma
    /// ("çok tıklanıyor ama satmıyor", "az görünüyor ama satıyor") her ürünün rakamını ister.
    /// ⚠️ `serde(default)`: bu alandan önce alınmış raporlarda YOK; analiz yenilenince dolar.
    #[serde(default)]
    pub product_traffic: Vec<ProductTraffic>,
}

#[derive(Serialize, serde::Deserialize, Clone)]
pub struct ProductTraffic {
    pub sku: String,
    pub clicks: f64,
    pub impressions: f64,
    pub position: f64,
}

#[derive(Serialize, serde::Deserialize)]
pub struct ReportPerformance {
    pub current: PageTotals,
    pub previous: Option<PageTotals>,
}

#[derive(Serialize, serde::Deserialize)]
pub struct PageTotals {
    pub clicks: f64,
    pub impressions: f64,
}

impl PageTotals {
    fn from_rows(rows: &[seo_data::PageStat]) -> Self {
        Self {
            clicks: rows.iter().map(|row| row.clicks).sum(),
            impressions: rows.iter().map(|row| row.impressions).sum(),
        }
    }
}

impl Default for OpportunityReport {
    fn default() -> Self {
        Self {
            analyzed_at: String::new(),
            days: 0,
            performance: None,
            opportunities: Vec::new(),
            invisible: Vec::new(),
            total_products: 0,
            matched: 0,
            eol: Vec::new(),
            eol_clicks: 0.0,
            striking: Vec::new(),
            cannibalization: Vec::new(),
            decay: Vec::new(),
            content_gaps: Vec::new(),
            navigational: Vec::new(),
            product_traffic: Vec::new(),
        }
    }
}

/// GSC'nin döndürdüğü URL ile feed'deki URL arasındaki zararsız farkları törpüler
/// (sondaki `/`, büyük/küçük harf). Aksi halde tek karakterlik fark yüzünden ürün
/// "Google'da görünmüyor" gibi raporlanırdı.
fn norm_url(u: &str) -> String {
    u.trim().trim_end_matches('/').to_lowercase()
}

const OPPORTUNITY_DAYS: i64 = 90;
type AnalysisProduct = (String, String, String, String, String, String, String);

#[derive(serde::Deserialize)]
pub struct SharedOpportunityInputs {
    pages: Vec<seo_data::PageStat>,
    products: Vec<AnalysisProduct>,
    queries: Option<Vec<seo_data::QueryPageStat>>,
    previous: Option<Vec<seo_data::PageStat>>,
    snapshot: Option<super::SharedSnapshot>,
}

#[tauri::command]
pub async fn analyze_opportunities(
    state: State<'_, AppState>,
    measurement_scope: Option<String>,
    mut shared: Option<SharedOpportunityInputs>,
) -> Result<OpportunityReport, String> {
    if measurement_scope.is_some() != shared.is_some() {
        return Err("Ortak GSC analiz girdileri eksik.".into());
    }
    let (gsc_json, gsc_site, products) = if let Some(input) = shared.as_mut() {
        (String::new(), String::new(), std::mem::take(&mut input.products))
    } else {
        let conn = state.conn.lock().unwrap();
        let gsc_json = db::get_setting(&conn, "gsc_service_account_json")?.unwrap_or_default();
        let gsc_site = db::get_setting(&conn, "gsc_site_url")?.unwrap_or_default();
        // Kategori/marka ve SEO iş durumu da alınır — fırsat listesinde "hiç dokunulmamış" ile
        // "çalışılmış ama hâlâ sorunlu" ayrımı için. Tek sorgu, ek ağ çağrısı yok.
        let mut stmt = conn
            .prepare(
                "SELECT p.sku, p.name, p.url, COALESCE(p.category,''), COALESCE(p.brand,''),
                        COALESCE(s.meta_status,'pending'), COALESCE(s.details_status,'pending')
                 FROM products p LEFT JOIN seo_status s ON s.sku = p.sku
                 WHERE p.url IS NOT NULL AND p.url <> ''",
            )
            .map_err(|e| format!("Ürünler okunamadı: {e}"))?;
        let rows: Vec<AnalysisProduct> = stmt
            .query_map([], |r| {
                Ok((
                    r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?,
                ))
            })
            .map_err(|e| format!("Ürünler okunamadı: {e}"))?
            .filter_map(|r| r.ok())
            .collect();
        (gsc_json, gsc_site, rows)
    };

    // Yapılandırılmamışsa sessizce boş liste DÖNME — kullanıcı "fırsat yok" sanır.
    if shared.is_none() && (gsc_json.trim().is_empty() || gsc_site.trim().is_empty()) {
        return Err(
            "Google Search Console bağlantısı kurulmamış. Ayarlar'dan service-account \
             dosyasını yükleyip mülk adresini girin."
                .to_string(),
        );
    }
    if products.is_empty() {
        return Err("Önce ürünleri senkronize edin.".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|e| format!("HTTP istemcisi oluşturulamadı: {e}"))?;

    // Tek çağrı: sayfa boyutunda tüm site. Ürün başına istek atmak 262 çağrı olurdu.
    let use_shared = shared.is_some();
    let (stats, shared_queries, shared_previous, shared_snapshot) = if let Some(input) = shared {
        (input.pages, input.queries, input.previous, input.snapshot)
    } else {
        let stats = seo_data::gsc::page_stats(&client, &gsc_json, gsc_site.trim(), OPPORTUNITY_DAYS, 25_000).await?;
        (stats, None, None, None)
    };

    let by_url: std::collections::HashMap<String, &seo_data::PageStat> =
        stats.iter().map(|s| (norm_url(&s.page), s)).collect();
    // Yol öneki türetmek için ham (normalize edilmemiş) ürün URL'leri
    let product_urls: Vec<String> = products.iter().map(|p| p.2.clone()).collect();
    // Sorgu analizi için TÜM ürünler — sayfa düzeyinde sorunsuz görünen bir ürün de
    // belirli bir sorguda 12. sırada olabilir.
    let product_index: std::collections::HashMap<String, (String, String)> = products
        .iter()
        .map(|p| (norm_url(&p.2), (p.0.clone(), p.1.clone())))
        .collect();
    let path_prefix = opportunity::common_path_prefix(&product_urls);

    let total_products = products.len();
    let mut opportunities = Vec::new();
    let mut invisible = Vec::new();
    let mut matched = 0usize;
    let mut product_traffic = Vec::new();

    for (sku, name, url, category, brand, meta_status, details_status) in products {
        match by_url.get(&norm_url(&url)) {
            Some(st) => {
                matched += 1;
                product_traffic.push(ProductTraffic {
                    sku: sku.clone(), clicks: st.clicks, impressions: st.impressions, position: st.position,
                });
                if let Some((reason, missed)) =
                    opportunity::classify(st.clicks, st.impressions, st.ctr, st.position)
                {
                    opportunities.push(opportunity::Opportunity {
                        sku,
                        name,
                        url,
                        clicks: st.clicks,
                        impressions: st.impressions,
                        ctr: st.ctr,
                        position: st.position,
                        missed_clicks: missed,
                        reason,
                        category,
                        brand,
                        meta_status,
                        details_status,
                    });
                }
            }
            None => invisible.push(InvisibleProduct { sku, name, url }),
        }
    }

    opportunity::sort_by_impact(&mut opportunities);

    // Satışta olmayan ama trafik alan sayfalar. `stats` zaten tüm siteyi içeriyor →
    // EK API ÇAĞRISI YOK. Ürün yolu, ürünlerin kendi URL'lerinden türetiliyor ki
    // blog/kategori sayfaları "satışta olmayan ürün" sanılmasın.
    // DİKKAT: `by_url` GSC sayfalarını tutuyor, kataloğu değil. "Satışta" kümesi
    // ÜRÜNLERDEN kurulmalı — yoksa her sayfa "satışta" sayılır ve EOL listesi hep boş çıkar.
    let live: std::collections::HashSet<String> =
        product_urls.iter().map(|u| norm_url(u)).collect();
    let page_tuples: Vec<(String, f64, f64, f64)> = stats
        .iter()
        .map(|s| (s.page.clone(), s.clicks, s.impressions, s.position))
        .collect();
    let eol = opportunity::find_eol(&page_tuples, &live, path_prefix.as_deref());
    let eol_clicks = eol.iter().map(|e| e.clicks).sum();

    // Sorgu düzeyi veri: ikinci bir GSC çağrısı (ölçüm: 24.204 satır, ~2,5 sn).
    // Yol öneki ürünlerden türetiliyor; blog/kategori sayfaları hiç gelmesin diye.
    // Bu çağrı başarısız olursa analizin GERİ KALANI YİNE DÖNSÜN — sorgu katmanı
    // ek bilgidir, onun yokluğu tüm raporu kaybettirmemeli.
    let mut icerik: (Vec<content_gap::ContentGap>, Vec<content_gap::Navigational>) =
        (Vec::new(), Vec::new());
    // 🔴 **Ürün yolu filtresi KALDIRILDI.** Daha önce `path_prefix` GSC'ye
    // `dimensionFilterGroups` olarak gidiyordu, yani blog/kategori/marka sorgu satırları
    // hiç indirilmiyordu. Ölçüldü (2026-08-12): filtre kalkınca +6.276 satır / +5.700 sorgu /
    // +101.118 gösterim geliyor ve içerik açığı tam olarak orada. Maliyet ihmal edilebilir:
    // 23.914 → 30.190 satır, 2,1 → 3,8 sn.
    let queries = if use_shared { shared_queries.ok_or_else(|| "GSC sorgu ayrıntıları alınamadı.".to_owned()) } else { seo_data::gsc::query_page_stats(
        &client,
        &gsc_json,
        gsc_site.trim(),
        OPPORTUNITY_DAYS,
        None,
        60_000,
    )
    .await };
    let (striking, cannibalization) = match queries {
        Ok(qp) => {
            let by_page: std::collections::HashMap<String, (String, String)> = opportunities
                .iter()
                .map(|o| (norm_url(&o.url), (o.sku.clone(), o.name.clone())))
                .chain(
                    // Fırsat listesinde olmayan ürünler de sorgu analizine girsin:
                    // bir ürün sayfa düzeyinde sorunsuz görünüp belirli bir sorguda
                    // 12. sırada olabilir.
                    product_index.iter().map(|(u, v)| (u.clone(), v.clone())),
                )
                .collect();
            let rows: Vec<(String, String, f64, f64, f64, f64)> = qp
                .iter()
                .map(|r| {
                    (
                        norm_url(&r.page),
                        r.query.clone(),
                        r.clicks,
                        r.impressions,
                        r.ctr,
                        r.position,
                    )
                })
                .collect();
            // Sorgu satırlarını sakla (eşik `metrics::kept` ile paylaşımlı) ve içerik
            // açığını çıkar. Bu bloğun `striking`/`cannibalization` ile aynı veriyi
            // kullanması bilinçli: aynı çekimden iki farklı soru cevaplanıyor.
            {
                let conn = state.conn.lock().unwrap();
                // ⚠️ Hata YUTULMUYOR. Önceki sürümde `let _ =` vardı ve şema uyuşmazlığı
                // yüzünden sorgu satırları sessizce hiç yazılmadı; sonuç, içerik üretiminin
                // bağlamsız çalışması oldu ve kimse fark etmedi (kullanıcının makinesinde
                // bulundu). Sessiz başarısızlık, gürültülü hatadan pahalı.
                if let Err(e) = kaydet_query_rows(&conn, &qp) {
                    eprintln!("sorgu satırları yazılamadı: {e}");
                }
                icerik = icerik_acigi(&conn, &qp, &product_index);
            }
            (
                opportunity::striking_distance(&rows, &by_page),
                opportunity::cannibalization(&rows, &by_page),
            )
        }
        Err(_) => (Vec::new(), Vec::new()),
    };

    // Trend: önceki 90 günü de çek ve karşılaştır. Ayrı bir GSC çağrısı; başarısız olursa
    // raporun geri kalanı yine dönsün — trend ek bilgidir.
    let previous = if use_shared { shared_previous.ok_or_else(|| "Önceki GSC dönemi alınamadı.".to_owned()) } else { seo_data::gsc::page_stats_offset(
        &client,
        &gsc_json,
        gsc_site.trim(),
        OPPORTUNITY_DAYS,
        OPPORTUNITY_DAYS,
        25_000,
    )
    .await };
    let decay = match previous.as_ref() {
        Ok(prev) => {
            let to_tuples = |v: &[seo_data::PageStat]| -> Vec<(String, f64, f64, f64)> {
                v.iter()
                    .map(|s| (norm_url(&s.page), s.clicks, s.impressions, s.position))
                    .collect()
            };
            opportunity::find_decay(&to_tuples(&stats), &to_tuples(prev), &product_index)
        }
        Err(_) => Vec::new(),
    };

    let report = OpportunityReport {
        analyzed_at: now_str(),
        days: OPPORTUNITY_DAYS,
        performance: Some(ReportPerformance {
            current: PageTotals::from_rows(&stats),
            previous: previous.as_ref().ok().map(|rows| PageTotals::from_rows(rows)),
        }),
        opportunities,
        invisible,
        total_products,
        matched,
        eol,
        eol_clicks,
        striking,
        cannibalization,
        decay,
        content_gaps: icerik.0,
        navigational: icerik.1,
        product_traffic,
    };

    // Önbelleğe al: GSC verisi günlük değişir, her sayfa açılışında API'ye gitmeye gerek yok.
    // ⚠️ Bu önbellek ÜZERİNE YAZILIYOR — geçmiş burada tutulmuyor, `metric_snapshots`'ta.
    if let Ok(json) = serde_json::to_string(&report) {
        let conn = state.conn.lock().unwrap();
        let _ = db::set_setting(&conn, "opportunity_json", &json);
    }

    // Ölçüm omurgası: son anlık görüntü ≥7 günse yenisini al. Hata yutuluyor — ölçüm
    // kaydı alınamadı diye fırsat analizi başarısız sayılmamalı.
    if use_shared {
        if let (Some(scope), Some(snapshot)) = (measurement_scope.as_deref(), shared_snapshot) {
            super::queue_shared_snapshot(&state, scope, snapshot)?;
        }
    } else {
        super::snapshot_if_due(&state, &gsc_json, gsc_site.trim(), &client).await;
    }

    Ok(report)
}

#[derive(Serialize)]
pub struct SuccessorSuggestion {
    /// Model bir halef seçtiyse dolu; "halef yok" dediyse boş.
    pub sku: Option<String>,
    pub name: Option<String>,
    pub url: Option<String>,
    pub reason: String,
    pub model: String,
    /// Deterministik adaylar — model seçmese de operatör kendi bakabilsin.
    pub candidates: Vec<opportunity::SuccessorCandidate>,
}

/// Sorgu × sayfa satırlarını saklar. Eşik sayfa satırlarıyla **aynı** (`metrics::kept`).
///
/// Tam yenileme: `query_rows` yalnızca en son çekimi tutuyor (gerekçe `db.rs`'de).
fn kaydet_query_rows(
    conn: &Connection,
    qp: &[seo_data::QueryPageStat],
) -> Result<usize, String> {
    let now = now_str();
    conn.execute("DELETE FROM query_rows", [])
        .map_err(|e| format!("Sorgu satırları temizlenemedi: {e}"))?;
    let mut stmt = conn
        .prepare(
            "INSERT OR REPLACE INTO query_rows
             (captured_at, window_days, page, query, clicks, impressions, position)
             VALUES (?1,?2,?3,?4,?5,?6,?7)",
        )
        .map_err(|e| format!("Sorgu satırları yazılamadı: {e}"))?;
    let mut n = 0usize;
    for r in qp {
        if !seo_core::metrics::kept(r.clicks, r.impressions) {
            continue;
        }
        if stmt
            .execute(params![
                now,
                OPPORTUNITY_DAYS,
                norm_url(&r.page),
                r.query,
                r.clicks,
                r.impressions,
                r.position
            ])
            .is_ok()
        {
            n += 1;
        }
    }
    Ok(n)
}

/// İçerik açığını çıkarır: navigasyonel sorguları ayırır, kalanı üç kovaya böler.
///
/// Sınıflandırma **envanter öncelikli** (`page_kind::classify_full`): IdeaSoft modülü açıksa
/// sayfa tipi ölçülüyor, kapalıysa segment yoluna düşülüyor.
fn icerik_acigi(
    conn: &Connection,
    qp: &[seo_data::QueryPageStat],
    product_index: &std::collections::HashMap<String, (String, String)>,
) -> (Vec<content_gap::ContentGap>, Vec<content_gap::Navigational>) {
    use std::collections::HashSet;

    let rows: Vec<(String, String, f64, f64, f64)> = qp
        .iter()
        .filter(|r| seo_core::metrics::kept(r.clicks, r.impressions))
        .map(|r| (norm_url(&r.page), r.query.clone(), r.clicks, r.impressions, r.position))
        .collect();

    // Markalar KATALOGDAN, site adı GSC adresinden — ikisi de koda gömülü değil.
    let markalar: HashSet<String> = conn
        .prepare("SELECT DISTINCT lower(trim(brand)) FROM products WHERE COALESCE(brand,'') <> ''")
        .and_then(|mut st| {
            st.query_map([], |r| r.get::<_, String>(0))
                .map(|it| it.filter_map(|x| x.ok()).collect())
        })
        .unwrap_or_default();
    let site = db::get_setting(conn, "gsc_site_url").ok().flatten().unwrap_or_default();
    let site_tokens: HashSet<String> =
        content_gap::site_brand_tokens(&site).into_iter().collect();

    let (kalan, nav) = content_gap::split_navigational(&rows, &markalar, &site_tokens);

    let envanter = super::load_inventory(conn);
    let urun_urls: Vec<String> = product_index.keys().cloned().collect();
    let urun_seg = opportunity::common_path_prefix(&urun_urls)
        .map(|p| p.trim_matches('/').to_string());
    // Segment etiketleri: envanter varsa gerekmiyor. IdeaSoft kapalıysa kullanıcı Ayarlar'dan
    // verecek — o akış henüz yok, o yüzden şimdilik boş ve etiketsiz segment iş düşürmüyor.
    let etiketler = std::collections::HashMap::new();

    let kind_of = |u: &str| page_kind::classify_full(u, &envanter, urun_seg.as_deref(), &etiketler);
    let name_of = |u: &str| product_index.get(u).map(|(_, ad)| ad.clone());
    let gaps = content_gap::find_gaps(&kalan, &kind_of, &name_of);
    (gaps, nav)
}

/// Satışta olmayan bir sayfa için halef ürün önerisi.
///
/// **İstek üzerine, tek sayfa için** çalışır — 1.073 EOL sayfanın tamamı için model çağırmak
/// günlük kotayı (flash modellerde 20/gün) anında tüketirdi. Trafik zaten en tepedeki
/// sayfalarda yoğunlaşıyor; operatör oradan başlar.
#[tauri::command]
pub async fn suggest_eol_successor(
    state: State<'_, AppState>,
    url: String,
    shared_catalog: Option<Vec<(String, String, String)>>,
) -> Result<SuccessorSuggestion, String> {
    let (api_key, catalog, zincir) = {
        let conn = state.conn.lock().unwrap();
        let key = db::get_setting(&conn, "gemini_api_key")?.unwrap_or_default();
        let catalog = shared_catalog.unwrap_or_else(|| super::live_catalog(&conn));
        (key, catalog, super::uretim_zinciri(&conn))
    };

    // Kod adayları daraltır (262 → 5), model karar verir. Bkz. successor_candidates dokümanı.
    let candidates = opportunity::successor_candidates(&url, &catalog, 5);
    if candidates.is_empty() {
        return Ok(SuccessorSuggestion {
            sku: None,
            name: None,
            url: None,
            reason: "Katalogda benzer bir ürün bulunamadı.".into(),
            model: String::new(),
            candidates,
        });
    }

    let pairs: Vec<(String, String)> = candidates
        .iter()
        .map(|c| (c.sku.clone(), c.name.clone()))
        .collect();
    let toplayici = super::CallToplayici::default();
    let kanal = toplayici.kanal();
    let chain = gemini::ChainCtx { models: zincir, log: Some(&kanal) };
    let sonuc = gemini::suggest_successor(&api_key, &url, &pairs, &chain).await;
    {
        let conn = state.conn.lock().unwrap();
        toplayici.yaz(&conn, "successor");
    }
    let produced = sonuc?;

    let (sku, name, url_out, reason) = match produced.value {
        Some((sku, reason)) => {
            let found = catalog.iter().find(|(s, _, _)| s == &sku);
            match found {
                Some((s, n, u)) => (Some(s.clone()), Some(n.clone()), Some(u.clone()), reason),
                // Şemadan geçmiş ama katalogda yoksa halef yok say.
                None => (None, None, None, "Uygun bir halef bulunamadı.".into()),
            }
        }
        None => (
            None,
            None,
            None,
            "Uygun bir halef bulunamadı — kategori sayfasına yönlendirmeyi değerlendirin.".into(),
        ),
    };

    Ok(SuccessorSuggestion {
        sku,
        name,
        url: url_out,
        reason,
        model: produced.model.to_string(),
        candidates,
    })
}

/// Önbellekteki son analiz (API'ye gitmeden). Hiç çalıştırılmadıysa `None`.
#[tauri::command]
pub fn get_opportunity_cache(
    state: State<'_, AppState>,
) -> Result<Option<OpportunityReport>, String> {
    let conn = state.conn.lock().unwrap();
    let raw = db::get_setting(&conn, "opportunity_json")?;
    // Ham `serde_json::Value` DÖNDÜRME: eski sürümden kalan önbellekte yeni alanlar
    // bulunmaz ve ön yüz eksik nesneyle çöker (v0.5.8'de yaşandı). Yapıdan geçirince
    // `serde(default)` devreye girer, ön yüz her zaman tam bir nesne alır.
    Ok(raw.and_then(|j| serde_json::from_str::<OpportunityReport>(&j).ok()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Regresyon (v0.5.8): rapora `eol` alanı eklendi, eski önbellekte yoktu ve ön yüz
    /// `report.eol.length` deyince Fırsatlar ekranı bomboş açıldı. Önbellek artık yapıdan
    /// geçiyor; eksik alanlar varsayılanla doluyor. Rapora alan eklerken bu test korur.
    #[test]
    fn old_opportunity_cache_still_parses() {
        // v0.5.6 biçimi: eol / eol_clicks YOK, fırsat satırında bağlam alanları YOK
        let old = r#"{
            "analyzed_at":"2026-07-28T10:00:00","days":90,"total_products":262,"matched":260,
            "invisible":[],
            "opportunities":[{"sku":"X","name":"Ürün","url":"u","clicks":1.0,"impressions":100.0,
                              "ctr":0.01,"position":8.0,"missed_clicks":2.3,"reason":"low_ctr"}]
        }"#;
        let r: OpportunityReport =
            serde_json::from_str(old).expect("eski önbellek çözümlenebilmeli");
        assert_eq!(r.opportunities.len(), 1);
        assert!(r.eol.is_empty(), "eksik alan varsayılana düşmeli, çözümleme kırılmamalı");
        assert_eq!(r.eol_clicks, 0.0);
        assert_eq!(r.matched, 260);
        assert!(r.performance.is_none());
    }

    #[test]
    fn page_totals_use_all_returned_rows() {
        let rows = [
            seo_data::PageStat { page: "/urun".into(), clicks: 10.0, impressions: 100.0, ctr: 0.1, position: 3.0 },
            seo_data::PageStat { page: "/kategori".into(), clicks: 5.0, impressions: 400.0, ctr: 0.0125, position: 7.0 },
        ];
        let totals = PageTotals::from_rows(&rows);
        assert_eq!(totals.clicks, 15.0);
        assert_eq!(totals.impressions, 500.0);
    }

    /// 🔬 **Ölçek modellemesi (Faz G) — raporun kendi ağırlığı.**
    ///
    /// `cargo test -p seo-yoneticisi olcek_rapor -- --ignored --nocapture`
    ///
    /// Analiz hızının darboğaz OLMADIĞI ölçüldü (bkz. `opportunity::olcek_analiz_10k`:
    /// 1 milyon sorgu satırı 1 saniyenin altında). Geriye şüphelenilecek tek yer kalıyor:
    /// rapor **tek bir `settings` satırında** JSON olarak duruyor ve bütün hâlde çözümlenip
    /// Tauri köprüsünden JS'e geçiyor.
    ///
    /// ⚠️ Ölçüldü, varsayılmadı: yükleme `if (!store.opportunity)` ile korunuyor
    /// (`ToolShell.vue`, `TodayPage.vue`, `OverviewPage.vue`, `AssistantPage.vue`), yani
    /// **uygulama başına bir kez** — her ekran açılışında değil. Maliyet tek seferlik, ama
    /// çözümlenen nesne oturum boyunca bellekte duruyor.
    ///
    /// Gerçek ölçüm (kullanıcının veritabanı, 2026-08-12): **283 ürün → 520 KB.**
    /// Buradaki oranlar o rapordan alındı (fırsat 45 · görünmez 13 · eol 2071 · yükselmeye
    /// yakın 116 · yarışan 5 · düşüş 47) ve 10 bin ürüne **doğrusal** ölçeklendi.
    ///
    /// ⚠️ Doğrusal ölçekleme bir varsayım: EOL sayısı ürün sayısıyla değil mağazanın
    /// geçmişiyle büyüyor. Yani bu sayı bir tahmin, ölçüm değil — ama büyüklük mertebesini
    /// verir ve asıl soru zaten o.
    #[test]
    #[ignore]
    fn olcek_rapor_10k() {
        use std::time::Instant;
        const KAT: usize = 35; // 283 → ~10.000 ürün

        let metin = |n: usize, ek: &str| format!("Ürün {n} — {ek} bir ürün adı örneği");
        let rapor = OpportunityReport {
            analyzed_at: "2026-08-12T10:00:00".into(),
            days: 90,
            performance: None,
            total_products: 283 * KAT,
            matched: 280 * KAT,
            opportunities: (0..45 * KAT)
                .map(|i| opportunity::Opportunity {
                    sku: format!("SKU.{i:06}"),
                    name: metin(i, "uzunca"),
                    url: format!("https://m.example.com/urun/urun-{i}"),
                    clicks: 3.0, impressions: 250.0, ctr: 0.012, position: 8.4,
                    missed_clicks: 12.5, reason: opportunity::Reason::LowCtr,
                    category: "Alt Kategori".into(), brand: "Marka".into(),
                    meta_status: "pending".into(), details_status: "pending".into(),
                })
                .collect(),
            invisible: (0..13 * KAT)
                .map(|i| InvisibleProduct {
                    sku: format!("SKU.G{i:05}"),
                    name: metin(i, "görünmez"),
                    url: format!("https://m.example.com/urun/gorunmez-{i}"),
                })
                .collect(),
            eol: (0..2071 * KAT)
                .map(|i| opportunity::EolPage {
                    url: format!("https://m.example.com/urun/eski-urun-{i}"),
                    slug: format!("eski-urun-{i}"),
                    clicks: 2.0, impressions: 180.0, position: 14.2,
                })
                .collect(),
            eol_clicks: 4200.0,
            striking: (0..116 * KAT)
                .map(|i| opportunity::QueryOpportunity {
                    sku: format!("SKU.{i:06}"),
                    name: metin(i, "yükselen"),
                    query: format!("örnek arama sorgusu {i}"),
                    clicks: 1.0, impressions: 90.0, ctr: 0.011, position: 11.0,
                    missed_clicks: 4.4,
                })
                .collect(),
            cannibalization: (0..5 * KAT)
                .map(|i| opportunity::Cannibalization {
                    query: format!("yarışan sorgu {i}"),
                    clicks: 10.0, impressions: 900.0,
                    pages: (0..3)
                        .map(|j| opportunity::CannibalPage {
                            sku: format!("SKU.{i:06}.{j}"),
                            name: metin(i * 3 + j, "yarışan"),
                            clicks: 3.0, impressions: 300.0, position: 9.0,
                        })
                        .collect(),
                })
                .collect(),
            decay: (0..47 * KAT)
                .map(|i| opportunity::Decay {
                    sku: format!("SKU.{i:06}"),
                    name: metin(i, "düşen"),
                    clicks_now: 4.0, clicks_before: 19.0,
                    position_now: 12.0, position_before: 6.5,
                    clicks_lost: 15.0,
                })
                .collect(),
            content_gaps: Vec::new(),
            navigational: Vec::new(),
            product_traffic: Vec::new(),
        };

        let t = Instant::now();
        let json = serde_json::to_string(&rapor).unwrap();
        let yazma = t.elapsed();

        let t = Instant::now();
        let geri: OpportunityReport = serde_json::from_str(&json).unwrap();
        let okuma = t.elapsed();

        println!("ÖLÇEK/rapor ~{} ürün", 283 * KAT);
        println!("  JSON boyutu   : {:>8.1} MB", json.len() as f64 / 1_048_576.0);
        println!("  serileştirme  : {:>8.0} ms", yazma.as_secs_f64() * 1000.0);
        println!("  çözümleme     : {:>8.0} ms  (uygulama başına bir kez)", okuma.as_secs_f64() * 1000.0);
        println!("  eol satırı    : {:>8}", geri.eol.len());
        assert_eq!(geri.eol.len(), 2071 * KAT);
    }
}
