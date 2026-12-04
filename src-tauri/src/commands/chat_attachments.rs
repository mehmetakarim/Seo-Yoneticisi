use std::io::{self, Write};
use std::path::Path;

use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const MAX_ATTACHMENT_BYTES: usize = 6 * 1024 * 1024;
const MAX_ATTACHMENT_NAME: usize = 160;

#[tauri::command]
pub async fn save_chat_attachment(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<bool, String> {
    let file_name = request
        .headers()
        .get("x-attachment-name")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| percent_decode_str(value).decode_utf8().ok())
        .and_then(|value| suggested_file_name(&value))
        .ok_or("Dosya adı geçersiz.")?;

    let bytes = match request.body() {
        InvokeBody::Raw(bytes) if (1..=MAX_ATTACHMENT_BYTES).contains(&bytes.len()) => {
            bytes.clone()
        }
        // Tauri uses an array on platforms that fall back to postMessage IPC.
        InvokeBody::Json(serde_json::Value::Array(bytes))
            if (1..=MAX_ATTACHMENT_BYTES).contains(&bytes.len()) =>
        {
            bytes
                .iter()
                .map(|byte| byte.as_u64().and_then(|byte| u8::try_from(byte).ok()))
                .collect::<Option<Vec<_>>>()
                .ok_or("Dosya içeriği geçersiz.")?
        }
        _ => return Err("Dosya boyutu geçersiz.".into()),
    };

    let mut dialog = window
        .dialog()
        .file()
        .set_title("Dosyayı kaydet")
        .set_file_name(file_name);
    #[cfg(desktop)]
    {
        dialog = dialog.set_parent(&window);
    }
    if let Ok(directory) = window.path().download_dir() {
        dialog = dialog.set_directory(directory);
    }

    let (sender, selection) = tokio::sync::oneshot::channel();
    dialog.save_file(move |path| {
        let _ = sender.send(path);
    });
    let Some(path) = selection.await.map_err(|_| "Kaydetme penceresi kapandı.")? else {
        return Ok(false);
    };
    let path = path.into_path().map_err(|_| "Dosya konumu geçersiz.")?;
    tauri::async_runtime::spawn_blocking(move || save_file(&path, &bytes))
        .await
        .map_err(|_| "Dosya kaydedilemedi.")?
        .map_err(|_| "Dosya seçilen konuma kaydedilemedi.")?;

    Ok(true)
}

fn suggested_file_name(name: &str) -> Option<String> {
    if name.chars().count() > MAX_ATTACHMENT_NAME
        || name.chars().any(|character| {
            character.is_control()
                || matches!(
                    character,
                    '/' | '\\' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'
                )
        })
    {
        return None;
    }
    let (stem, extension) = name.trim().rsplit_once('.')?;
    if !matches!(
        extension.to_ascii_lowercase().as_str(),
        "pdf" | "png" | "jpg" | "jpeg" | "webp" | "gif"
    ) {
        return None;
    }
    let stem: String = stem
        .chars()
        .map(|character| match character {
            '<' | '>' | ':' | '"' | '|' | '?' | '*' => '_',
            _ => character,
        })
        .collect();
    let stem = stem.trim_matches(|character: char| character == '.' || character.is_whitespace());
    let stem = if stem.is_empty() { "Dosya" } else { stem };
    let device = stem
        .split('.')
        .next()
        .unwrap_or(stem)
        .trim_end()
        .to_ascii_uppercase();
    let reserved = matches!(device.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || device
            .strip_prefix("COM")
            .or_else(|| device.strip_prefix("LPT"))
            .is_some_and(|number| {
                matches!(
                    number,
                    "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )
            });
    let prefix = if reserved { "_" } else { "" };
    Some(format!("{prefix}{stem}.{extension}"))
}

fn save_file(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let directory = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let mut temporary = tempfile::NamedTempFile::new_in(directory)?;
    temporary.write_all(bytes)?;
    temporary.as_file().sync_all()?;
    temporary.persist(path)?;
    Ok(())
}
