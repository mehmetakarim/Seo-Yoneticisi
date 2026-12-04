use seo_core::chat_links::{self, LinkPreview};

#[tauri::command]
pub async fn team_chat_link_preview(url: String, video_id: Option<String>) -> Option<LinkPreview> {
    chat_links::preview(&url, video_id.as_deref()).await
}
