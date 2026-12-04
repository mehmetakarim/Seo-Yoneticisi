//! Ürün listesi, detay okuma ve durum işaretleme komutları.

use super::*;

#[tauri::command]
pub async fn sync_feed(state: State<'_, AppState>) -> Result<sync::SyncSummary, String> {
    let url = {
        let conn = state.conn.lock().unwrap();
        db::feed_url(&conn)?
    };
    // Feed adresi artık varsayılana düşmüyor (bkz. db::feed_url) → boşsa kullanıcıya ne
    // yapması gerektiği söylenmeli. Aksi halde `fetch_and_parse` teknik bir URL hatası döner.
    if url.trim().is_empty() {
        return Err(
            "Feed adresi ayarlı değil. Ayarlar'dan girin veya kurulum sihirbazını çalıştırın."
                .to_string(),
        );
    }
    let items = feed::fetch_and_parse(&url).await?;
    let mut conn = state.conn.lock().unwrap();
    sync::sync_products(&mut conn, items)
}

#[tauri::command]
pub fn get_last_sync(state: State<'_, AppState>) -> Result<Option<sync::SyncSummary>, String> {
    let conn = state.conn.lock().unwrap();
    sync::last_sync(&conn)
}

pub(super) const SHARED_PRODUCTS: &str = r#"
WITH products AS (
  SELECT json_extract(item.value,'$.sku') AS sku, json_extract(item.value,'$.name') AS name,
         json_extract(item.value,'$.facts.brand') AS brand,
         json_extract(item.value,'$.facts.main_category') AS main_category,
         json_extract(item.value,'$.facts.category') AS category,
         json_extract(item.value,'$.facts.quantity') AS quantity,
         json_extract(item.value,'$.facts.url') AS url,
         json_extract(item.value,'$.facts.img_url') AS img_url,
         json_extract(item.value,'$.facts.picture2') AS picture2,
         json_extract(item.value,'$.facts.picture3') AS picture3,
         json_extract(item.value,'$.facts.picture4') AS picture4,
         json_extract(item.value,'$.facts.title') AS title,
         json_extract(item.value,'$.facts.descriptions') AS descriptions,
         json_extract(item.value,'$.facts.keywords') AS keywords,
         json_extract(item.value,'$.facts.search_keywords') AS search_keywords,
         json_extract(item.value,'$.facts.details') AS details,
          NULL AS feed_fp, NULL AS feed_changed, local.sku IS NULL AS catalog_only
  FROM json_each(:catalog) item
  LEFT JOIN main.products local ON local.sku = json_extract(item.value,'$.sku')
), shared_seo AS (
  SELECT p.sku, json_extract(cloud.value, '$.revision') AS revision,
         json_extract(cloud.value, '$.draft.meta_status') AS meta_status,
         json_extract(cloud.value, '$.draft.details_status') AS details_status,
         json_extract(cloud.value, '$.draft.target_keyword') AS target_keyword,
         json_extract(cloud.value, '$.draft.draft_title') AS draft_title,
         json_extract(cloud.value, '$.draft.draft_descriptions') AS draft_descriptions,
         json_extract(cloud.value, '$.draft.draft_keywords') AS draft_keywords,
         json_extract(cloud.value, '$.draft.draft_search_keywords') AS draft_search_keywords,
         json_extract(cloud.value, '$.draft.draft_details') AS draft_details,
         json_extract(cloud.value, '$.draft.tech_status') AS tech_status,
         json_extract(cloud.value, '$.draft.tech_specs_json') AS tech_specs_json,
         json_extract(cloud.value, '$.draft.image_check_json') AS image_check_json,
         json_extract(cloud.value, '$.draft.image_check_fp') AS image_check_fp,
         CASE WHEN json_type(cloud.value, '$.draft.reviewed_fp') = 'text'
              THEN json_extract(cloud.value, '$.draft.reviewed_fp') END AS reviewed_fp,
         CASE WHEN json_type(cloud.value, '$.draft.reviewed_facts_json') IN ('object', 'text')
              THEN json_extract(cloud.value, '$.draft.reviewed_facts_json') END AS reviewed_facts_json,
         json_extract(cloud.value, '$.draft.ideasoft_pushed_at') AS ideasoft_pushed_at,
         json_extract(cloud.value, '$.draft.ideasoft_product_id') AS ideasoft_product_id,
         json_extract(cloud.value, '$.draft.ideasoft_seo_rule') AS ideasoft_seo_rule,
         json_extract(cloud.value, '$.draft.tech_source_text') AS tech_source_text,
         json_extract(cloud.value, '$.draft.tech_history_json') AS tech_history_json,
         json_extract(cloud.value, '$.draft.meta_model') AS meta_model,
         json_extract(cloud.value, '$.draft.details_model') AS details_model,
         json_extract(cloud.value, '$.draft.tech_model') AS tech_model,
         json_extract(cloud.value, '$.draft.meta_history_json') AS meta_history_json,
         json_extract(cloud.value, '$.draft.details_history_json') AS details_history_json,
         json_extract(cloud.value, '$.draft.research_json') AS research_json
  FROM products p
  LEFT JOIN json_each(:seo) cloud ON json_extract(cloud.value, '$.sku') = p.sku
)
"#;

pub(super) struct SharedFeedReview {
    pub(super) current: fingerprint::FeedFacts,
    pub(super) fingerprint: String,
    pub(super) note: Option<String>,
    pub(super) previous: Option<fingerprint::FeedFacts>,
}

pub(super) fn shared_feed_review(
    mut current: fingerprint::FeedFacts,
    reviewed_fp: Option<String>,
    snapshot: Option<String>,
) -> SharedFeedReview {
    let mut previous: Option<fingerprint::FeedFacts> = snapshot
        .as_deref()
        .filter(|value| value.trim_start().starts_with('{'))
        .and_then(|value| serde_json::from_str(value).ok());
    // Older imports may have a fingerprint from the local four-slot gallery.
    let legacy_matches = previous.is_none()
        && reviewed_fp.as_deref().is_some_and(|reviewed| reviewed == fingerprint::fingerprint(&current));
    current.images.retain(|url| !url.trim().is_empty());
    let fingerprint = fingerprint::fingerprint(&current);
    let note = if let Some(prior) = &mut previous {
        prior.images.retain(|url| !url.trim().is_empty());
        let changed = fingerprint::changed_fields(prior, &current);
        (!changed.is_empty()).then(|| changed.join(", "))
    } else {
        (!legacy_matches && reviewed_fp.as_deref().is_some_and(|reviewed|
            !reviewed.trim().is_empty() && reviewed != fingerprint
        )).then(|| "feed verisi".into())
    };
    SharedFeedReview { current, fingerprint, note, previous }
}

#[tauri::command]
pub fn list_products(
    state: State<'_, AppState>,
    filter: Option<String>,
    search: Option<String>,
) -> Result<Vec<ProductRow>, String> {
    let conn = state.conn.lock().unwrap();
    read_product_rows(&conn, filter, search, None)
}

#[tauri::command]
pub fn list_team_products(state: State<'_, AppState>, products: serde_json::Value, seo_records: Option<serde_json::Value>) -> Result<Vec<ProductRow>, String> {
    let conn = state.conn.lock().unwrap();
    read_product_rows(&conn, None, None, Some((&products.to_string(), &seo_records.unwrap_or_else(|| serde_json::json!([])).to_string())))
}

fn read_product_rows(
    conn: &Connection, filter: Option<String>, search: Option<String>, catalog: Option<(&str, &str)>,
) -> Result<Vec<ProductRow>, String> {
    let snapshot = if catalog.is_some() { "s.reviewed_facts_json" } else { "NULL" };
    let query = format!("SELECT p.sku, p.name, p.brand, p.img_url, p.title, p.descriptions, p.details,
                    COALESCE(s.meta_status,'pending'), COALESCE(s.details_status,'pending'),
                    s.target_keyword, s.draft_title, s.draft_descriptions, s.draft_details,
                    COALESCE(s.tech_status,'pending'), s.tech_specs_json,
                    p.picture2, p.picture3, p.picture4,
                    p.feed_fp, s.reviewed_fp, p.feed_changed,
                     s.ideasoft_pushed_at, s.image_check_json, p.main_category, p.category, {snapshot}
             FROM products p LEFT JOIN seo_status s ON s.sku = p.sku
              ORDER BY p.name COLLATE NOCASE");
    let sql = if catalog.is_some() { format!("{SHARED_PRODUCTS}{}", query.replace("LEFT JOIN seo_status", "LEFT JOIN shared_seo")) } else { query };
    let mut stmt = conn.prepare(&sql)
        .map_err(|e| format!("Ürün listesi hazırlanamadı: {e}"))?;
    let bindings: &[(&str, &dyn rusqlite::ToSql)] = if let Some((ref products, ref seo)) = catalog {
        &[(":catalog", products), (":seo", seo)]
    } else { &[] };
    let rows = stmt
        .query_map(bindings, |row| {
            let name: String = row.get(1)?;
            let brand: Option<String> = row.get(2)?;
            let img_url: Option<String> = row.get(3)?;
            let details: Option<String> = row.get(6)?;
            let images = [img_url.clone(), row.get(15)?, row.get(16)?, row.get(17)?];
            let image_count = images.iter().flatten().filter(|url| !url.trim().is_empty()).count();
            let reviewed_fp = row.get(19)?;
            let feed_changed = if catalog.is_some() {
                shared_feed_review(
                    fingerprint::FeedFacts {
                        name: name.clone(),
                        brand: brand.clone().unwrap_or_default(),
                        main_category: row.get::<_, Option<String>>(23)?.unwrap_or_default(),
                        category: row.get::<_, Option<String>>(24)?.unwrap_or_default(),
                        details: details.clone().unwrap_or_default(),
                        images: images.into_iter().map(Option::unwrap_or_default).collect(),
                    },
                    reviewed_fp,
                    row.get(25)?,
                ).note
            } else {
                feed_change_note(row.get(18)?, reviewed_fp, row.get(20)?)
            };
            Ok(RowData {
                sku: row.get(0)?,
                name,
                brand,
                img_url,
                title: row.get(4)?,
                descriptions: row.get(5)?,
                details,
                meta_status: row.get(7)?,
                details_status: row.get(8)?,
                target_keyword: row.get(9)?,
                draft_title: row.get(10)?,
                draft_descriptions: row.get(11)?,
                draft_details: row.get(12)?,
                tech_status: row.get(13)?,
                tech_specs_json: row.get(14)?,
                image_count,
                feed_changed,
                pushed: row.get::<_, Option<String>>(21)?.is_some(),
                // Görsel kontrolü yapılmışsa sorunlu olanları say; yapılmamışsa 0 (bilinmiyor
                // ≠ sorunlu — olmayan bir kusurdan puan kırmak yanıltıcı olurdu).
                image_problems: row
                    .get::<_, Option<String>>(22)?
                    .and_then(|j| serde_json::from_str::<Vec<images::ImageCheck>>(&j).ok())
                    .map(|v| v.iter().filter(|c| !c.ok).count())
                    .unwrap_or(0),
            })
        })
        .map_err(|e| format!("Ürün listesi okunamadı: {e}"))?
        .filter_map(Result::ok);

    let q = search.unwrap_or_default().trim().to_lowercase();
    let f = filter.unwrap_or_default();
    let mut out = Vec::new();
    for r in rows {
        if !q.is_empty()
            && !r.name.to_lowercase().contains(&q)
            && !r.sku.to_lowercase().contains(&q)
        {
            continue;
        }
        let meta = meta_badge_of(&r);
        let details = details_badge_of(&r);
        let meta_done = r.meta_status == "done";
        let details_done = r.details_status == "done";
        let has_tech = r
            .tech_specs_json
            .as_deref()
            .map(str::trim)
            .map_or(false, |j| !j.is_empty() && j != "[]");
        let overall = overall_status(&OverallInput {
            meta,
            details,
            meta_done,
            details_done,
            tech_done: r.tech_status == "done",
            has_tech,
            image_count: r.image_count,
        });
        let keep = match f.as_str() {
            "" | "hepsi" => true, // filtre yok: tamamlananlar dahil her şey
            "tumu" => overall != OverallStatus::Tamamlandi,
            "eksik" => overall == OverallStatus::Eksik,
            "hatali" => overall == OverallStatus::Hatali,
            "bekliyor" => overall == OverallStatus::Bekliyor,
            "uygun" => overall == OverallStatus::Uygun,
            "tamamlandi" => overall == OverallStatus::Tamamlandi,
            // Onaydan sonra kaynak verisi değişenler — "sessizce bayatlayan" ürünler.
            "degisti" => r.feed_changed.is_some(),
            other => return Err(format!("Bilinmeyen filtre: {other}")),
        };
        // Skor `overall`dan bağımsız hesaplanıyor: ikisi farklı soruları cevaplıyor.
        let health = seo_core::health::evaluate(&seo_core::health::HealthInput {
            meta_done,
            details_done,
            tech_done: r.tech_status == "done",
            image_count: r.image_count,
            image_problems: r.image_problems,
            pushed: r.pushed,
        });

        if keep {
            out.push(ProductRow {
                sku: r.sku,
                name: r.name,
                brand: r.brand,
                img_url: r.img_url,
                meta_badge: meta,
                details_badge: details,
                overall,
                meta_done,
                details_done,
                tech_done: r.tech_status == "done",
                image_count: r.image_count,
                feed_changed: r.feed_changed,
                health: health.score,
                health_missing: health.missing,
            });
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn get_product(state: State<'_, AppState>, sku: String) -> Result<ProductDetail, String> {
    let conn = state.conn.lock().unwrap();
    read_detail(&conn, &sku)
}

#[tauri::command]
pub fn get_team_product(state: State<'_, AppState>, product: serde_json::Value, seo_records: Option<serde_json::Value>) -> Result<ProductDetail, String> {
    let sku = product["sku"].as_str().ok_or("Ortak katalog kaydında SKU yok.")?.to_owned();
    let conn = state.conn.lock().unwrap();
    read_product_detail(&conn, &sku, Some((&serde_json::json!([product]).to_string(), &seo_records.unwrap_or_else(|| serde_json::json!([])).to_string())))
}

#[tauri::command]
pub fn set_target_keyword(state: State<'_, AppState>, sku: String, kw: String) -> Result<(), String> {
    let conn = state.conn.lock().unwrap();
    ensure_seo_row(&conn, &sku)?;
    conn.execute(
        "UPDATE seo_status SET target_keyword = ?2, updated_at = ?3 WHERE sku = ?1",
        params![sku, kw.trim(), now_str()],
    )
    .map_err(|e| format!("Hedef kelime kaydedilemedi: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn save_meta_draft(
    state: State<'_, AppState>,
    sku: String,
    title: String,
    descriptions: String,
    search_keywords: String,
) -> Result<(), String> {
    let conn = state.conn.lock().unwrap();
    ensure_seo_row(&conn, &sku)?;
    conn.execute(
        "UPDATE seo_status SET draft_title = ?2, draft_descriptions = ?3,
                draft_search_keywords = ?4, updated_at = ?5
         WHERE sku = ?1",
        params![sku, title, descriptions, search_keywords, now_str()],
    )
    .map_err(|e| format!("Taslak kaydedilemedi: {e}"))?;
    Ok(())
}

/// Ürünün Schema.org `Product` JSON-LD çıktısı — sayfaya yapıştırılmaya hazır script etiketi.
///
/// Veri **üretilmiyor**, elde olandan derleniyor: ad/sku/marka/kategori feed'den, açıklama
/// meta alanından (taslak öncelikli — sayfaya çıkacak olan o), görseller galeriden, özellikler
/// teknik tablodan. Model çağrısı yok, dolayısıyla halüsinasyon yüzeyi de yok.
///
/// ⚠️ Fiyat/stok/puan bilinçli olarak DIŞARIDA — gerekçesi `seo_core::jsonld` başlığında.
#[tauri::command]
pub fn get_jsonld(state: State<'_, AppState>, sku: String) -> Result<String, String> {
    let conn = state.conn.lock().unwrap();
    product_jsonld(read_detail(&conn, &sku)?)
}

#[tauri::command]
pub fn get_team_jsonld(
    state: State<'_, AppState>,
    product: serde_json::Value,
    seo_records: Vec<serde_json::Value>,
) -> Result<String, String> {
    let detail = get_team_product(state, product, Some(serde_json::Value::Array(seo_records)))?;
    product_jsonld(detail)
}

fn product_jsonld(d: ProductDetail) -> Result<String, String> {
    let facts = jsonld::ProductFacts {
        name: d.name,
        sku: d.sku,
        brand: d.brand.unwrap_or_default(),
        // Alt kategori daha belirleyici; yoksa ana kategoriye düşülüyor.
        category: d.category.or(d.main_category).unwrap_or_default(),
        // Taslak varsa taslak: yayımlandığında sayfada duracak olan metin o.
        description: d.draft_descriptions.or(d.descriptions).unwrap_or_default(),
        url: d.url.unwrap_or_default(),
        images: d.gallery,
    };
    let specs = d.tech_specs.unwrap_or_default();
    jsonld::build(&facts, &specs)
        .map(|n| jsonld::render_script(&n))
        .ok_or_else(|| {
            "JSON-LD üretilemedi: ürünün adı veya sayfa adresi yok. Feed'i senkronlayın."
                .to_string()
        })
}

/// "Ne değişti?" — onaylanan hâl ile şu anki feed verisini karşılaştırır.
///
/// ⚠️ Karşılaştırma **onay anına** göre yapılıyor, son senkrona göre değil: kullanıcı arada
/// iki değişikliği de görmediyse ikisi birden gösterilmeli.
///
/// Onay kaydı yoksa (`has_snapshot=false`) yalnızca alan adları dönüyor — özellikten önce
/// onaylanmış ürünlerde önceki değerler kaydedilmemişti ve geri getirilemez.
#[tauri::command]
pub fn get_feed_diff(state: State<'_, AppState>, sku: String) -> Result<FeedDiff, String> {
    let conn = state.conn.lock().unwrap();
    let now = db::read_feed_facts(&conn, &sku)
        .ok_or_else(|| format!("Ürün bulunamadı: {sku}"))?;
    let (snapshot, note): (Option<String>, Option<String>) = conn
        .query_row(
            "SELECT s.reviewed_facts_json, p.feed_changed FROM products p
             LEFT JOIN seo_status s ON s.sku = p.sku WHERE p.sku = ?1",
            [&sku],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| format!("Karşılaştırma verisi okunamadı: {e}"))?;

    let old: Option<fingerprint::FeedFacts> =
        snapshot.as_deref().and_then(|j| serde_json::from_str(j).ok());
    Ok(build_feed_diff(old, now, note))
}

/// Karşılaştırmanın saf hâli — veritabanı dokunuşu yok, doğrudan test edilebilir.
pub(super) fn build_feed_diff(
    old: Option<fingerprint::FeedFacts>,
    now: fingerprint::FeedFacts,
    note: Option<String>,
) -> FeedDiff {
    let temiz = |v: Vec<String>| -> Vec<String> {
        v.into_iter().filter(|s| !s.trim().is_empty()).collect()
    };
    let Some(old) = old else {
        // Onay kaydı yok: elimizdeki tek bilgi senkronun yazdığı alan adları. Kullanıcıya
        // boş bir karşılaştırma göstermek yerine bunu açıkça söylemek gerekiyor.
        return FeedDiff {
            has_snapshot: false,
            changed_fields: note
                .unwrap_or_default()
                .split(", ")
                .filter(|s| !s.trim().is_empty())
                .map(str::to_string)
                .collect(),
            fields: Vec::new(),
            images_old: Vec::new(),
            images_new: temiz(now.images),
        };
    };

    let changed = fingerprint::changed_fields(&old, &now);
    let fields = changed
        .iter()
        .filter_map(|f| {
            let (a, b) = (old.text_of(f)?, now.text_of(f)?);
            Some(FeedFieldDiff {
                field: (*f).to_string(),
                // Açıklamada kullanıcı işaretlemeyi değil metni karşılaştırıyor.
                old: seo_core::validation::html_strip(a),
                new: seo_core::validation::html_strip(b),
            })
        })
        .collect();
    FeedDiff {
        has_snapshot: true,
        changed_fields: changed.iter().map(|s| (*s).to_string()).collect(),
        fields,
        images_old: temiz(old.images),
        images_new: temiz(now.images),
    }
}

/// "Baktım, içerik hâlâ doğru" — bayrağı düşürür, içeriğe DOKUNMAZ.
///
/// Feed değiştiğinde her zaman yeniden üretim gerekmiyor: bazen değişen alan zaten
/// üretilmiş metni etkilemiyor. Bu düğme olmasaydı kullanıcının bayraktan kurtulmak için
/// "tamamlandı"yı kapatıp açması gerekirdi — durum alanını yalan söylemeye zorlayan bir çözüm.
#[tauri::command]
pub fn mark_feed_reviewed(state: State<'_, AppState>, sku: String) -> Result<(), String> {
    let conn = state.conn.lock().unwrap();
    mark_reviewed(&conn, &sku)?;
    log_event(&conn, &sku, "feed_ack", false);
    Ok(())
}

#[tauri::command]
pub fn mark_meta_done(state: State<'_, AppState>, sku: String) -> Result<String, String> {
    let conn = state.conn.lock().unwrap();
    ensure_seo_row(&conn, &sku)?;
    let current: String = conn
        .query_row("SELECT meta_status FROM seo_status WHERE sku = ?1", [&sku], |r| r.get(0))
        .map_err(|e| format!("SEO durumu okunamadı: {e}"))?;
    let next = if current == "done" { "pending" } else { "done" };
    conn.execute(
        "UPDATE seo_status SET meta_status = ?2, updated_at = ?3 WHERE sku = ?1",
        params![sku, next, now_str()],
    )
    .map_err(|e| format!("SEO durumu güncellenemedi: {e}"))?;
    if next == "done" {
        mark_reviewed(&conn, &sku)?;
        // ⚠️ `reaches_store = false`: yerel işaretleme Google'ın gördüğünü değiştirmiyor.
        // Zaman çizelgesinde bağlam olarak duruyor, sonuç puanlamasına girmiyor.
        log_event(&conn, &sku, "meta_done", false);
    }
    Ok(next.to_string())
}

#[tauri::command]
pub fn mark_details_done(state: State<'_, AppState>, sku: String) -> Result<String, String> {
    let conn = state.conn.lock().unwrap();
    ensure_seo_row(&conn, &sku)?;
    let current: String = conn
        .query_row("SELECT details_status FROM seo_status WHERE sku = ?1", [&sku], |r| r.get(0))
        .map_err(|e| format!("SEO durumu okunamadı: {e}"))?;
    let next = if current == "done" { "pending" } else { "done" };
    conn.execute(
        "UPDATE seo_status SET details_status = ?2, updated_at = ?3 WHERE sku = ?1",
        params![sku, next, now_str()],
    )
    .map_err(|e| format!("SEO durumu güncellenemedi: {e}"))?;
    if next == "done" {
        mark_reviewed(&conn, &sku)?;
        // ⚠️ `reaches_store = false`: yerel işaretleme Google'ın gördüğünü değiştirmiyor.
        // Zaman çizelgesinde bağlam olarak duruyor, sonuç puanlamasına girmiyor.
        log_event(&conn, &sku, "details_done", false);
    }
    Ok(next.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use seo_core::fingerprint::FeedFacts;

    #[test]
    fn shared_catalog_ignores_local_drafts_and_preserves_database_rows() {
        let conn = Connection::open_in_memory().unwrap();
        db::init(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO products (sku, name, quantity) VALUES ('A', 'Local A', 1), ('OLD', 'Local only', 1);
             INSERT INTO seo_status (sku, draft_title, meta_status) VALUES ('A', 'Local draft', 'done');",
        ).unwrap();
        let catalog = r#"[
            {"sku":"A","name":"Shared A","facts":{"quantity":9}},
            {"sku":"B","name":"Shared B","facts":{"brand":"Test"}}
        ]"#;
        let rows = read_product_rows(&conn, None, None, Some((catalog, "[]"))).unwrap();
        assert_eq!(rows.iter().map(|row| row.sku.as_str()).collect::<Vec<_>>(), ["A", "B"]);
        assert!(!rows[0].meta_done);
        let selected = read_product_detail(&conn, "A", Some((catalog, "[]"))).unwrap();
        assert_eq!(selected.quantity, Some(9));
        assert_eq!(selected.draft_title, None);
        assert!(!selected.catalog_only);
        let seo = r#"[{"sku":"A","revision":2,"draft":{"draft_title":"Cloud title","tech_status":"done"}}]"#;
        let shared = read_product_detail(&conn, "A", Some((catalog, seo))).unwrap();
        assert_eq!(shared.seo_revision, Some(2));
        assert_eq!(shared.draft_title.as_deref(), Some("Cloud title"));
        let shared_rows = read_product_rows(&conn, None, None, Some((catalog, seo))).unwrap();
        assert!(!shared_rows[0].meta_done);
        assert_eq!(read_detail(&conn, "A").unwrap().draft_title.as_deref(), Some("Local draft"));
        assert!(read_product_detail(&conn, "B", Some((catalog, "[]"))).unwrap().catalog_only);
        assert_eq!(read_detail(&conn, "A").unwrap().name, "Local A");
        assert!(read_detail(&conn, "OLD").is_ok());
        assert!(read_detail(&conn, "B").is_err());
    }

    #[test]
    fn shared_feed_review_uses_cloud_snapshot_for_list_and_detail() {
        let conn = Connection::open_in_memory().unwrap();
        db::init(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO products (sku, name, feed_fp, feed_changed)
             VALUES ('A', 'Local', 'local', 'marka');",
        ).unwrap();
        let catalog = serde_json::json!([{ "sku": "A", "name": "Shared A", "facts": {
            "brand": "Shared Brand", "category": "Current category",
            "details": "<p>Current details</p>", "img_url": "https://cdn/a.jpg",
            "picture2": " ", "picture3": "https://cdn/b.jpg",
        } }]).to_string();
        let same = FeedFacts {
            name: "Shared A".into(),
            brand: "Shared Brand".into(),
            category: "Current category".into(),
            details: "<p>Current details</p>".into(),
            images: vec!["https://cdn/a.jpg".into(), "".into(), "https://cdn/b.jpg".into(), "".into()],
            ..FeedFacts::default()
        };
        let mut previous = same.clone();
        previous.category = "Previous category".into();
        previous.details = "<p>Previous details</p>".into();
        previous.images.swap(0, 2);
        for snapshot in [
            serde_json::to_value(&previous).unwrap(),
            serde_json::Value::String(serde_json::to_string(&previous).unwrap()),
        ] {
            let seo = serde_json::json!([{ "sku": "A", "revision": 1, "draft": {
                "reviewed_fp": fingerprint::fingerprint(&previous), "reviewed_facts_json": snapshot,
            } }]).to_string();
            let rows = read_product_rows(&conn, None, None, Some((&catalog, &seo))).unwrap();
            let detail = read_product_detail(&conn, "A", Some((&catalog, &seo))).unwrap();
            assert_eq!(rows[0].feed_changed, detail.feed_changed);
            assert_eq!(detail.feed_changed.as_deref(), Some("kategori, açıklama, görseller"));
            let diff = detail.feed_diff.unwrap();
            assert!(diff.has_snapshot);
            assert_eq!(diff.fields[1].old, "Previous details");
            assert_eq!(diff.fields[1].new, "Current details");
            assert_eq!(diff.images_old, ["https://cdn/b.jpg", "https://cdn/a.jpg"]);
            assert_eq!(diff.images_new, ["https://cdn/a.jpg", "https://cdn/b.jpg"]);
        }
        let legacy = serde_json::json!([{ "sku": "A", "revision": 1, "draft": {
            "reviewed_fp": fingerprint::fingerprint(&same), "reviewed_facts_json": "{",
        } }]).to_string();
        assert!(read_product_detail(&conn, "A", Some((&catalog, &legacy))).unwrap().feed_diff.is_none());
        let legacy = serde_json::json!([{ "sku": "A", "revision": 1, "draft": {
            "reviewed_fp": fingerprint::fingerprint(&previous),
        } }]).to_string();
        let legacy = read_product_detail(&conn, "A", Some((&catalog, &legacy))).unwrap();
        assert_eq!(legacy.feed_changed.as_deref(), Some("feed verisi"));
        assert!(!legacy.feed_diff.unwrap().has_snapshot);

        let solo = read_detail(&conn, "A").unwrap();
        assert!(solo.feed_fingerprint.is_none());
        assert!(solo.feed_diff.is_none());
    }

    #[test]
    fn shared_jsonld_uses_only_the_shared_catalog_and_shared_draft() {
        let conn = Connection::open_in_memory().unwrap();
        db::init(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO products (sku, name) VALUES ('A', 'Local A');
             INSERT INTO seo_status (sku, draft_descriptions) VALUES ('A', 'Local description');",
        ).unwrap();
        let catalog = r#"[{"sku":"A","name":"Shared A","facts":{"url":"https://example.com/a","descriptions":"Catalog description"}}]"#;
        let detail = read_product_detail(&conn, "A", Some((catalog, "[]"))).unwrap();
        let code = product_jsonld(detail).unwrap();
        assert!(code.contains("Catalog description"));
        assert!(!code.contains("Local description"));

        let seo = r#"[{"sku":"A","revision":1,"draft":{"draft_descriptions":"Shared description","tech_specs_json":[{"group":"Screen","rows":[{"label":"Resolution","value":"1080p"}]}]}}]"#;
        let detail = read_product_detail(&conn, "A", Some((catalog, seo))).unwrap();
        let code = product_jsonld(detail).unwrap();
        assert!(code.contains("Shared description"));
        assert!(code.contains("1080p"));
    }

    fn facts() -> FeedFacts {
        FeedFacts {
            name: "Lenovo ThinkPad E16".into(),
            brand: "Lenovo".into(),
            main_category: "Bilgisayar".into(),
            category: "Notebook".into(),
            details: "<p>Güçlü performans</p>".into(),
            images: vec!["https://cdn/a.jpg".into(), "https://cdn/b.jpg".into()],
        }
    }

    /// Kullanıcının sorduğu şey: "içeriği nasıl kontrol edeceğim?" — cevabı bu.
    /// Alan adı yetmiyor, ESKİ ve YENİ değer yan yana gelmeli.
    #[test]
    fn eski_ve_yeni_deger_birlikte_donuyor() {
        let mut yeni = facts();
        yeni.name = "Lenovo ThinkPad E16 Gen 2".into();
        yeni.details = "<p>Yenilenmiş açıklama</p>".into();

        let d = build_feed_diff(Some(facts()), yeni, None);
        assert!(d.has_snapshot);
        assert_eq!(d.changed_fields, vec!["ad", "açıklama"]);
        let ad = d.fields.iter().find(|f| f.field == "ad").expect("ad farkı yok");
        assert_eq!(ad.old, "Lenovo ThinkPad E16");
        assert_eq!(ad.new, "Lenovo ThinkPad E16 Gen 2");
        // Açıklamada HTML değil METİN karşılaştırılıyor: kullanıcı etikete bakmıyor.
        let ac = d.fields.iter().find(|f| f.field == "açıklama").unwrap();
        assert_eq!(ac.old, "Güçlü performans");
        assert!(!ac.new.contains('<'), "HTML etiketleri ayıklanmadı: {}", ac.new);
    }

    /// Görseller metin olarak değil, iki liste hâlinde dönüyor — arayüz küçük resim gösteriyor.
    #[test]
    fn gorsel_degisikligi_iki_liste_olarak_doner() {
        let mut yeni = facts();
        yeni.images = vec!["https://cdn/a.jpg".into(), "https://cdn/c.jpg".into()];

        let d = build_feed_diff(Some(facts()), yeni, None);
        assert_eq!(d.changed_fields, vec!["görseller"]);
        // Görsel alanı metin farkı üretmiyor (text_of None döner) — boş satır çizilmesin.
        assert!(d.fields.is_empty(), "görsel için metin farkı üretildi");
        assert_eq!(d.images_old.len(), 2);
        assert_eq!(d.images_new, vec!["https://cdn/a.jpg", "https://cdn/c.jpg"]);
    }

    /// 🔴 Özellikten ÖNCE onaylanmış ürünlerde önceki değerler kayıtlı değil ve geri
    /// getirilemez. Bu durumda boş bir karşılaştırma göstermek kullanıcıyı yanıltır —
    /// arayüzün "kayıt yok" diyebilmesi için bayrak dönüyor.
    #[test]
    fn onay_kaydi_yoksa_yalnizca_alan_adlari_doner() {
        let d = build_feed_diff(None, facts(), Some("görseller, açıklama".into()));
        assert!(!d.has_snapshot);
        assert_eq!(d.changed_fields, vec!["görseller", "açıklama"]);
        assert!(d.fields.is_empty());
        assert!(d.images_old.is_empty(), "olmayan geçmiş uydurulmuş");
        assert_eq!(d.images_new.len(), 2, "şu anki görseller yine de gösterilmeli");
    }

    #[test]
    fn bos_gorsel_alanlari_listeye_girmez() {
        let mut eski = facts();
        eski.images = vec!["https://cdn/a.jpg".into(), "".into(), "  ".into()];
        let mut yeni = facts();
        yeni.images = vec!["https://cdn/z.jpg".into(), "".into(), "".into()];
        let d = build_feed_diff(Some(eski), yeni, None);
        assert_eq!(d.images_old, vec!["https://cdn/a.jpg"]);
        assert_eq!(d.images_new, vec!["https://cdn/z.jpg"]);
    }

    /// 🔧 **BAKIM ARACI — diğer `_real` testlerin aksine VERİ YAZIYOR.**
    ///
    /// Belirtilen ürünlerin feed bayrağını, uygulamadaki "gözden geçirdim" düğmesiyle **aynı
    /// kod yolundan** (`mark_reviewed`) temizler: parmak izi damgalanır, karşılaştırma
    /// anlık görüntüsü saklanır, not silinir. SQL'i elle taklit etmek üç adımdan birini
    /// atlayıp "Neler değişti?" ekranını sessizce boşaltırdı.
    ///
    /// ```text
    /// SEO_DB=~/Library/.../seo-yoneticisi.db SEO_SKUS=A-1,B-2 \
    ///   cargo test feed_ack_real -- --ignored --nocapture
    /// ```
    ///
    /// ⚠️ Önce yedek alın; bu test geri alınamaz bir yazma yapıyor.
    #[test]
    #[ignore]
    fn feed_ack_real() {
        let db = std::env::var("SEO_DB").expect("SEO_DB yok");
        let skus = std::env::var("SEO_SKUS").expect("SEO_SKUS yok");
        let conn = Connection::open(&db).unwrap();

        for sku in skus.split(',').map(str::trim).filter(|s| !s.is_empty()) {
            let onceki: Option<String> = conn
                .query_row("SELECT feed_changed FROM products WHERE sku = ?1", [sku], |r| r.get(0))
                .unwrap_or(None);
            match onceki {
                Some(b) => {
                    mark_reviewed(&conn, sku).unwrap();
                    log_event(&conn, sku, "feed_ack", false);
                    println!("{sku}: '{b}' temizlendi");
                }
                None => println!("{sku}: bayrak zaten yok, dokunulmadı"),
            }
        }

        let kalan: i64 = conn
            .query_row("SELECT COUNT(*) FROM products WHERE feed_changed IS NOT NULL", [], |r| {
                r.get(0)
            })
            .unwrap();
        println!("katalogda kalan bayrak: {kalan}");
    }
}
