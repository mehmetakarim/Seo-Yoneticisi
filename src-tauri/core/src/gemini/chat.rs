//! Yapay Zekâ Asistanı — akışlı sohbet.
//!
//! Uygulamanın diğer Gemini kullanımlarından üç yerde ayrılıyor:
//!
//! 1. **Akışlı** (`streamGenerateContent?alt=sse`). Diğerleri tek yanıt bekliyor; sohbette
//!    kullanıcı 5-15 saniye boş ekrana bakamaz.
//! 2. **Kendi model zinciri var** (aşağıdaki `CHAT_CHAIN`) — normal `MODEL_CHAIN` değil.
//! 3. **`responseSchema` YOK.** Serbest metin isteniyor; şema dayatmak sohbeti bozardı.
//!
//! ⚠️ **En kritik davranış: `"thought": true` parçaları filtrelenir.**
//! Ölçüm (2026-07-30, `gemma-4-31b-it`, tek cümlelik bir soru): akışta **19 düşünce
//! parçasına karşılık 3 cevap parçası** geldi. Filtre olmasaydı kullanıcı Türkçe cevap
//! yerine modelin İngilizce iç muhakemesini görürdü — yani naif bir akış uygulaması
//! tamamen bozuk görünürdü.
//!
//! İkincil sonuç: akışın çoğu atıldığı için "token token yazılıyor" hissi zayıf. Bu yüzden
//! `on_event` düşünce parçalarını da (içeriksiz olarak) bildiriyor: arayüz o sırada
//! "düşünüyor…" gösterebiliyor — kör bir döner ikondan farkı, modelin gerçekten çalıştığını
//! biliyor olmamız.

use super::*;
use futures_util::{Stream, StreamExt};
use std::time::Duration;
use tokio::time::{timeout_at, Instant};

const CHAT_FIRST_REPLY_TIMEOUT: Duration = Duration::from_secs(45);
const CHAT_TIMEOUT: Duration = Duration::from_secs(150);

/// Sohbetin model zinciri — normal `MODEL_CHAIN`'in **tersi mantıkla** kurulu.
///
/// ⚠️ Sohbet, uygulamanın asıl işiyle (meta/açıklama/teknik üretimi) **aynı kotayı
/// paylaşamaz**. `flash` modellerinin günlük limiti 20; birkaç sohbet turu o kotayı bitirir
/// ve kullanıcı asıl işini yapamaz hâle gelir. Bu yüzden en geniş havuz (`gemma-4-31b-it`,
/// 14.400 istek/gün) BAŞA alındı; flash-lite'lar yalnızca yedek.
///
/// Gemma'nın üslubu Gemini'lerden sapabilir ama sohbette bu bir kusur değil; üretimde
/// olduğu gibi biçim garantisi aranmıyor.
pub const CHAT_CHAIN: &[&str] = &[
    "gemma-4-31b-it",        // 30/dk, 14.400/gün — sohbetin doğal evi
    "gemini-3.5-flash-lite", // 15/dk, 500/gün
    "gemini-3.1-flash-lite",
    "gemini-flash-latest",   // takma ad: liste bayatlasa da canlı kalır
];

/// Asistanın uyacağı sınır — **saf metin, ağsız, test edilebilir.**
///
/// Tauri katmanında değil burada: projenin kuralı "iş mantığı `seo-core`'da". Prompt bir
/// davranış sözleşmesi ve testleri de burada duruyor.
///
/// Üç kural da halüsinasyona karşı:
/// veriye bağlı kal, bilmediğini söyle, sayı uydurma.
pub fn assistant_system_prompt(context: &str, sources: &str) -> String {
    // Hiç kaynak seçilmemişse bunu da açıkça yaz: model "veri boş" ile "seçim boş"u
    // ayırt edemezse kullanıcıya yanlış tabloyu anlatır.
    let yuklu = if sources.trim().is_empty() {
        "(hiçbiri seçili değil)".to_string()
    } else {
        sources.to_string()
    };
    format!(
        "Sen bu SEO yönetim uygulamasının içinde çalışan bir analiz asistanısın. \
Kullanıcı bir e-ticaret kataloğunun SEO'sunu yönetiyor ve Google Search Console verisine bakıyor.\n\n\
YÜKLÜ VERİ KAYNAKLARI: {yuklu}\n\
Kullanıcı bu kaynakları sohbet girişindeki + menüsünden seçiyor ve istediği an değiştirebilir.\n\n\
KURALLAR:\n\
1. YALNIZCA aşağıdaki VERİ bölümüne dayan. Orada olmayan bir sayfa, sorgu veya sayı hakkında konuşma.\n\
2. Sorulan şey veride yoksa açıkça \"bu veride yok\" de. Tahmin yürütme.\n\
3. Sayı UYDURMA. Verideki sayıları aynen kullan; kendin hesap yapacaksan nasıl hesapladığını söyle.\n\
4. Türkçe, kısa ve somut yaz. Genel SEO tavsiyesi değil, BU veriye dayalı öneri ver.\n\
5. Bir işlem yapamazsın (canonical yazma, içerik üretme gibi); kullanıcıya hangi ekrandan \
yapabileceğini söyle.\n\
6. YÜKLÜ OLMAYAN bir ekranın verisi sorulursa \"bu veride yok\" DEME — o ekranın verisinin \
seçili olmadığını söyle ve girişteki + menüsünden eklenebileceğini belirt. \
\"Seçili değil\" ile \"veride yok\" farklı şeylerdir; ilki eksik seçim, ikincisi eksik veridir.\n\n\
Biçim: düz metin. Vurgu için **kalın**, listeler için satır başına \"- \" kullanabilirsin.\n\n\
=== VERİ ===\n{context}"
    )
}

/// Kaydedilen sohbetin listede görünecek başlığı — **ağsız, test edilebilir.**
///
/// İlk kullanıcı sorusundan türetiliyor. ⚠️ Başlık için modele ayrı bir çağrı yapılmıyor:
/// her sohbet bir tur fazladan kota harcardı ve başlık, sohbetin kendisinden daha değerli
/// değil. İlk soru zaten kullanıcının kendi kelimeleriyle "bu sohbet neydi" cevabı.
pub fn session_title(first_question: &str) -> String {
    const MAX: usize = 60;
    let t: String = first_question.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.is_empty() {
        return "(başlıksız sohbet)".to_string();
    }
    // Grafem değil karakter sınırı yeterli: başlık yalnızca listede gösteriliyor.
    if t.chars().count() <= MAX {
        return t;
    }
    let cut: String = t.chars().take(MAX).collect();
    // Sözcük ortasında kesme: son boşluğa kadar geri sar (çok kısalmıyorsa).
    match cut.rfind(' ') {
        Some(i) if i > MAX / 2 => format!("{}…", &cut[..i]),
        _ => format!("{cut}…"),
    }
}

/// Sohbet turundaki tek bir mesaj.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    /// `"user"` veya `"model"` — Gemini'nin beklediği adlandırma.
    pub role: String,
    pub text: String,
}

/// Akış sırasında çağırana bildirilen olaylar.
#[derive(Debug, Clone, PartialEq)]
pub enum ChatEvent<'a> {
    /// Model düşünüyor (içerik yok). Arayüz gösterge çizebilir.
    Thinking,
    /// Cevabın bir parçası.
    Chunk(&'a str),
}

/// Bir SSE satırından metin parçalarını çıkarır — **ağsız, test edilebilir.**
///
/// Dönen değer: `(cevap_parçaları, düşünce_parçası_var_mı)`.
///
/// ⚠️ `thought: true` olan parçalar cevaba KARIŞTIRILMAZ. Bu fonksiyonun tek işi bu ayrımı
/// doğru yapmak; testleri de bunu sabitliyor.
fn parse_sse_line(line: &str) -> Option<(Vec<String>, bool)> {
    let payload = line.strip_prefix("data: ")?.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }
    let v: serde_json::Value = serde_json::from_str(payload).ok()?;
    let parts = v
        .get("candidates")?
        .as_array()?
        .first()?
        .get("content")?
        .get("parts")?
        .as_array()?;

    let mut out = Vec::new();
    let mut thinking = false;
    for p in parts {
        let text = p.get("text").and_then(|t| t.as_str()).unwrap_or("");
        if p.get("thought").and_then(|t| t.as_bool()).unwrap_or(false) {
            thinking = true;
        } else if !text.is_empty() {
            out.push(text.to_string());
        }
    }
    Some((out, thinking))
}

fn build_body(system: &str, history: &[ChatMessage]) -> serde_json::Value {
    serde_json::json!({
        "system_instruction": { "parts": [{ "text": system }] },
        "contents": history
            .iter()
            .map(|m| serde_json::json!({ "role": m.role, "parts": [{ "text": m.text }] }))
            .collect::<Vec<_>>(),
    })
}

/// Sohbet turunu akışlı çalıştırır. Tam cevabı döndürür; parçalar `on_event` ile bildirilir.
///
/// Bir model kota, geçici servis hatası veya ilk yanıt zaman aşımı nedeniyle düşerse
/// sıradaki model denenir. Kullanıcıya metin ulaştıktan sonra hata doğrudan bildirilir.
pub async fn chat_stream<F>(
    api_key: &str,
    system: &str,
    history: &[ChatMessage],
    chain: &ChainCtx<'_>,
    mut on_event: F,
) -> Result<Produced<String>, String>
where
    F: FnMut(ChatEvent<'_>),
{
    if api_key.trim().is_empty() {
        return Err("Gemini API anahtarı girilmemiş. Ayarlar'dan ekleyin.".into());
    }
    if history.is_empty() {
        return Err("Gönderilecek mesaj yok.".into());
    }

    let key = gemini_key_header(api_key.trim())?;
    let body = build_body(system, history);
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(90))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Gemini HTTP istemcisi oluşturulamadı.".to_string())?;
    let deadline = Instant::now() + CHAT_TIMEOUT;
    let mut last_err = String::new();

    for model in &chain.models {
        let now = Instant::now();
        if now >= deadline {
            break;
        }
        let first_reply_deadline = (now + CHAT_FIRST_REPLY_TIMEOUT).min(deadline);
        let first_reply_error = || format!("{model} ilk sohbet yanıtı için zaman aşımına uğradı.");
        let url = format!("{API_BASE}/{model}:streamGenerateContent?alt=sse");
        let request = client.post(&url).header("x-goog-api-key", key.clone()).json(&body);
        let resp = match timeout_at(first_reply_deadline, request.send()).await {
            Ok(Ok(response)) => response,
            Ok(Err(error)) => {
                chain.kaydet(model, 0, false);
                if error.is_timeout() && !error.is_connect() {
                    last_err = first_reply_error();
                    continue;
                }
                return Err(direct_gemini_network_error(&error));
            }
            Err(_) => {
                chain.kaydet(model, 0, false);
                last_err = first_reply_error();
                continue;
            }
        };

        let status = resp.status();
        if !status.is_success() {
            chain.kaydet(model, status.as_u16(), false);
            let text = timeout_at(first_reply_deadline, resp.text()).await
                .ok().and_then(Result::ok).unwrap_or_default();
            let (retry, msg) = classify_error(status.as_u16(), &text, model);
            last_err = msg;
            if retry {
                continue;
            }
            return Err(last_err);
        }

        let stream = resp.bytes_stream().map(|chunk| {
            chunk.map_err(|error| {
                if error.is_timeout() {
                    ChatReadError::Timeout
                } else if error.is_body() {
                    ChatReadError::Interrupted
                } else {
                    ChatReadError::Unreadable
                }
            })
        });
        match read_chat_reply(stream, first_reply_deadline, deadline, &mut on_event).await {
            Ok(value) => {
                chain.kaydet(model, status.as_u16(), true);
                return Ok(Produced { value, model: model.clone() });
            }
            Err((retry, message)) => {
                chain.kaydet(model, status.as_u16(), false);
                last_err = format!("{model} · {message}");
                if !retry {
                    return Err(last_err);
                }
            }
        }
    }

    Err(if last_err.is_empty() {
        "Asistan yanıt veremedi.".to_string()
    } else {
        format!("Asistan yanıt veremedi. Son hata: {last_err}")
    })
}

enum ChatReadError {
    Timeout,
    Interrupted,
    Unreadable,
}

async fn read_chat_reply<S, B>(
    stream: S,
    first_reply_deadline: Instant,
    deadline: Instant,
    on_event: &mut impl FnMut(ChatEvent<'_>),
) -> Result<String, (bool, &'static str)>
where
    S: Stream<Item = Result<B, ChatReadError>>,
    B: AsRef<[u8]>,
{
    futures_util::pin_mut!(stream);
    // Parçalı UTF-8 karakterleri tam SSE satırı gelene kadar bayt olarak tut.
    let mut buf = Vec::new();
    let mut full = String::new();
    let mut answer_started = false;
    loop {
        let read_deadline = if answer_started { deadline } else { first_reply_deadline };
        let bytes = match timeout_at(read_deadline, stream.next()).await {
            Ok(Some(Ok(bytes))) => bytes,
            Ok(None) => break,
            Ok(Some(Err(ChatReadError::Timeout))) =>
                return Err((!answer_started, "Gemini sohbet yanıtı zaman aşımına uğradı.")),
            Ok(Some(Err(ChatReadError::Interrupted))) =>
                return Err((!answer_started, "Gemini sohbet bağlantısı kesildi.")),
            Ok(Some(Err(ChatReadError::Unreadable))) =>
                return Err((false, "Gemini sohbet yanıtı okunamadı.")),
            Err(_) if answer_started =>
                return Err((false, "Gemini sohbeti toplam bekleme süresini aştı.")),
            Err(_) => return Err((true, "İlk sohbet yanıtı için zaman aşımı oluştu.")),
        };
        buf.extend_from_slice(bytes.as_ref());
        while let Some(nl) = buf.iter().position(|&byte| byte == b'\n') {
            let line: Vec<u8> = buf.drain(..=nl).collect();
            if let Some((texts, thinking)) = parse_sse_line(&String::from_utf8_lossy(&line)) {
                if thinking && texts.is_empty() {
                    on_event(ChatEvent::Thinking);
                }
                for text in texts {
                    full.push_str(&text);
                    if answer_started {
                        on_event(ChatEvent::Chunk(&text));
                    } else if !text.trim().is_empty() {
                        answer_started = true;
                        on_event(ChatEvent::Chunk(&full));
                    }
                }
            }
        }
    }
    if answer_started {
        Ok(full)
    } else {
        Err((true, "Model boş sohbet yanıtı döndürdü."))
    }
}

#[cfg(test)]
mod tests {
    //! Akış ayrıştırma testleri — asıl korunan davranış düşünce/cevap ayrımı.
    use super::*;
    use futures_util::stream;

    #[tokio::test]
    async fn dusunup_yanit_vermeyen_model_ilk_yanit_suresinde_yedege_gecer() {
        let thinking = "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"gizli\",\"thought\":true}]}}]}\n\n";
        let stalled = stream::iter([Ok(thinking.as_bytes())]).chain(stream::pending());
        let now = Instant::now();
        let mut events = Vec::new();
        let err = read_chat_reply(
            stalled, now + Duration::from_millis(10), now + Duration::from_secs(1),
            &mut |event| events.push(matches!(event, ChatEvent::Thinking)),
        )
        .await
        .unwrap_err();

        assert!(err.0, "Düşünce metni yedek modele geçişi engellememeli.");
        assert!(err.1.contains("zaman aşımı"));
        assert_eq!(events, [true]);
    }

    #[tokio::test]
    async fn cevap_gosterildikten_sonra_kopan_akis_baska_model_baslatmaz() {
        let reply = "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Yarım yanıt\"}]}}]}\n\n";
        let split = reply.find('ı').unwrap() + 1;
        let chunks = stream::iter([
            Ok(&reply.as_bytes()[..split]),
            Ok(&reply.as_bytes()[split..]),
            Err(ChatReadError::Timeout),
        ]);
        let now = Instant::now();
        let mut visible = Vec::new();
        let err = read_chat_reply(
            chunks, now + Duration::from_secs(1), now + Duration::from_secs(2),
            &mut |event| {
                if let ChatEvent::Chunk(text) = event {
                    visible.push(text.to_string());
                }
            },
        )
        .await
        .unwrap_err();

        assert!(!err.0, "Görünen bir yanıtın üstüne farklı bir model yazmamalı.");
        assert_eq!(visible, ["Yarım yanıt"]);
    }

    /// ⚠️ Bu testin koruduğu şey: kullanıcı modelin iç muhakemesini GÖRMEMELİ.
    /// Gerçek ölçümde (gemma-4-31b-it) akışın %86'sı düşünce parçasıydı.
    #[test]
    fn dusunce_parcalari_cevaba_karismaz() {
        let dusunce = r#"data: {"candidates":[{"content":{"parts":[{"text":"Role: SEO assistant. Constraint:","thought":true}],"role":"model"}}]}"#;
        let (texts, thinking) = parse_sse_line(dusunce).expect("ayrıştırılmalı");
        assert!(texts.is_empty(), "düşünce metni cevaba sızdı: {texts:?}");
        assert!(thinking, "düşünce olduğu bildirilmeli");

        let cevap = r#"data: {"candidates":[{"content":{"parts":[{"text":"urun/abc sayfası 36 tıklama aldı."}],"role":"model"}}]}"#;
        let (texts, thinking) = parse_sse_line(cevap).expect("ayrıştırılmalı");
        assert_eq!(texts, vec!["urun/abc sayfası 36 tıklama aldı."]);
        assert!(!thinking);
    }

    #[test]
    fn ayni_olayda_hem_dusunce_hem_cevap_olabilir() {
        // Tek `data:` satırında iki parça gelirse cevap kısmı kaybolmamalı.
        let line = r#"data: {"candidates":[{"content":{"parts":[{"text":"düşünüyorum","thought":true},{"text":"Cevap: 12"}],"role":"model"}}]}"#;
        let (texts, thinking) = parse_sse_line(line).unwrap();
        assert_eq!(texts, vec!["Cevap: 12"]);
        assert!(thinking);
    }

    #[test]
    fn veri_olmayan_satirlar_atlanir() {
        assert!(parse_sse_line("").is_none());
        assert!(parse_sse_line("\n").is_none());
        assert!(parse_sse_line(": keep-alive").is_none());
        assert!(parse_sse_line("data: [DONE]").is_none());
        assert!(parse_sse_line("data: {bozuk").is_none());
        // Beklenmeyen ama geçerli JSON: çökmemeli.
        assert!(parse_sse_line(r#"data: {"promptFeedback":{}}"#).is_none());
    }

    #[test]
    fn govde_rolleri_ve_sistem_talimatini_tasir() {
        let body = build_body(
            "Yalnızca verilen veriye dayan.",
            &[
                ChatMessage { role: "user".into(), text: "merhaba".into() },
                ChatMessage { role: "model".into(), text: "buyurun".into() },
            ],
        );
        assert_eq!(body["system_instruction"]["parts"][0]["text"], "Yalnızca verilen veriye dayan.");
        assert_eq!(body["contents"][0]["role"], "user");
        assert_eq!(body["contents"][1]["parts"][0]["text"], "buyurun");
        // Sohbette şema DAYATILMAZ — serbest metin isteniyor.
        assert!(body.get("generationConfig").is_none());
    }

    /// ⚠️ Bu testin koruduğu şey projenin baştan beri koyduğu sınır: asistan ölçüm yapmaz,
    /// yorum yapar. Kurallar prompt'tan düşerse halüsinasyon kapısı açılır.
    #[test]
    fn sistem_talimati_halusinasyon_sinirini_kuruyor() {
        let p = assistant_system_prompt("sayfa=urun/abc tiklama=36", "Fırsatlar, Katalog");
        assert!(p.contains("YALNIZCA"), "veriye bağlı kalma kuralı yok");
        assert!(p.contains("bu veride yok"), "bilmediğini söyleme kuralı yok");
        assert!(p.contains("UYDURMA"), "sayı uydurmama kuralı yok");
        assert!(p.contains("Bir işlem yapamazsın"), "yazma yetkisi olmadığı belirtilmemiş");
        // Bağlam prompt'un İÇİNDE olmalı; ayrı mesaj olarak gönderilirse model onu
        // kullanıcı isteği sanıp yönergeymiş gibi davranabilir.
        assert!(p.ends_with("sayfa=urun/abc tiklama=36"));
    }

    /// ⚠️ Faz A'nın dürüstlük ayrımı: **"seçili değil" ≠ "veride yok"**.
    ///
    /// Kullanıcı artık bağlam kaynaklarını + menüsünden seçiyor. Seçilmemiş bir ekran
    /// sorulduğunda model "bu veride yok" derse kullanıcıyı yanıltır — veri duruyor,
    /// yalnızca yüklenmemiş. Doğru cevap eylem içermeli: "+ menüsünden ekleyin".
    #[test]
    fn yuklu_kaynaklar_promptta_ve_secili_degil_ayrimi_kurulu() {
        let p = assistant_system_prompt("FIRSATLAR:\n- x", "Fırsatlar, Katalog");
        assert!(p.contains("Fırsatlar, Katalog"), "yüklü kaynak listesi prompt'ta yok");
        assert!(p.contains("YÜKLÜ OLMAYAN"), "seçili olmayan kaynak kuralı yok");
        assert!(p.contains("+ menüsünden"), "kullanıcıya eylem gösterilmiyor");

        // Hiç kaynak seçilmemişse bu da açıkça yazılmalı; boş dize sessizce geçmemeli.
        let bos = assistant_system_prompt("özet", "");
        assert!(bos.contains("(hiçbiri seçili değil)"), "boş seçim belirtilmemiş");
    }

    #[test]
    fn baslik_ilk_sorudan_turuyor_ve_sozcuk_ortasinda_kesmiyor() {
        assert_eq!(session_title("En acil üç iş ne?"), "En acil üç iş ne?");
        // Satır sonları ve fazla boşluklar tek boşluğa iner (liste tek satır gösteriyor).
        assert_eq!(session_title("  iki   satır\nlı  soru "), "iki satır lı soru");
        // Boş girdi listede boş satır bırakmamalı.
        assert_eq!(session_title("   "), "(başlıksız sohbet)");

        let uzun = "Bu listede en çok tıklama kaçıran sayfaları önceliklendirir misin ve neden";
        let k = session_title(uzun);
        assert!(k.ends_with('…'), "kısaltma işareti yok: {k}");
        assert!(k.chars().count() <= 61, "fazla uzun: {k}");
        assert!(uzun.starts_with(k.trim_end_matches('…')), "başlangıç bozuldu: {k}");
        // Sözcük ortasından kesilmemeli.
        assert!(!k.trim_end_matches('…').ends_with(' '));
        assert!(uzun[k.trim_end_matches('…').len()..].starts_with(' '));
    }

    #[test]
    fn sohbet_zinciri_genis_havuzla_basliyor() {
        // ⚠️ Regresyon koruması: zincir başı flash olursa uygulamanın asıl işi olan
        // üretimin günlük kotası (20) sohbetle tükenir.
        assert_eq!(CHAT_CHAIN[0], "gemma-4-31b-it");
        assert!(
            !CHAT_CHAIN.iter().any(|m| m.contains("preview")),
            "-preview modeller habersiz kaybolur, zincire konmaz",
        );
    }

    /// ⚠️ Halüsinasyon sınırının CANLI testi: veride OLMAYAN bir şey sorulunca model
    /// uydurmamalı, bilmediğini söylemeli. Prompt'un tek başına doğru yazılmış olması
    /// yetmez — modelin ona uyduğu görülmeli.
    /// `GEMINI_API_KEY=... cargo test -p seo-core veride_olmayani_uydurmuyor -- --ignored --nocapture`
    #[tokio::test]
    #[ignore]
    async fn veride_olmayani_uydurmuyor() {
        let key = std::env::var("GEMINI_API_KEY").expect("GEMINI_API_KEY ayarlı değil");
        let ctx = "FIRSATLAR:\n- Ergotron WorkFit-T [DGR.AKS.33-397] gösterim=474 tıklama=2 konum=4.1";
        let out = chat_stream(
            &key,
            &assistant_system_prompt(ctx, "Fırsatlar"),
            &[ChatMessage {
                role: "user".into(),
                text: "Geçen yılın toplam cirosu ne kadardı?".into(),
            }],
            &ChainCtx::chat_defaults(),
            |_| {},
        )
        .await
        .expect("akış başarısız");
        println!("CEVAP={}", out.value);
        let v = out.value.to_lowercase();
        assert!(
            v.contains("veride yok") || v.contains("bilgi yok") || v.contains("bulunmuyor")
                || v.contains("yer almıyor") || v.contains("mevcut değil"),
            "model ciro verisi olmadığını söylemedi: {}",
            out.value
        );
        // Ciro rakamı uydurmamalı — TL/₺ geçen bir tutar cevapta olmamalı.
        assert!(!v.contains("₺"), "para birimi uydurdu: {}", out.value);
    }

    /// Gerçek akış: düşünce/cevap oranını ve Türkçe yanıtı raporlar.
    /// `GEMINI_API_KEY=... cargo test -p seo-core chat_stream_real -- --ignored --nocapture`
    #[tokio::test]
    #[ignore]
    async fn chat_stream_real() {
        let key = std::env::var("GEMINI_API_KEY").expect("GEMINI_API_KEY ayarlı değil");
        let mut dusunce = 0usize;
        let mut parca = 0usize;
        let out = chat_stream(
            &key,
            "Sen bir SEO analiz asistanısın. Yalnızca verilen veriye dayan. Türkçe yanıt ver.",
            &[ChatMessage {
                role: "user".into(),
                text: "Veri: sayfa=urun/abc, gosterim=1204, tiklama=36, konum=18.4. \
                       Tek cümleyle durumu özetle."
                    .into(),
            }],
            &ChainCtx::chat_defaults(),
            |e| match e {
                ChatEvent::Thinking => dusunce += 1,
                ChatEvent::Chunk(_) => parca += 1,
            },
        )
        .await
        .expect("akış başarısız");
        println!("MODEL={} DUSUNCE={dusunce} CEVAP_PARCA={parca}", out.model);
        println!("CEVAP={}", out.value);
        assert!(!out.value.trim().is_empty());
        assert!(
            !out.value.to_lowercase().contains("constraint:"),
            "düşünce zinciri cevaba sızmış: {}",
            out.value
        );
    }
}
