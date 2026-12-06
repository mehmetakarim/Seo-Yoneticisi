use serde::Serialize;
use std::{
    collections::VecDeque,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{
    window::Color, AppHandle, Emitter, EventTarget, Manager, PhysicalPosition, PhysicalSize, State,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent,
};
use tokio::sync::Mutex;

const MAIN_LABEL: &str = "main";
const PLAYER_LABEL: &str = "team-chat-player";
const STATE_EVENT: &str = "team-chat-pip-state";
const BOOKMARK_LIMIT: usize = 64;
const PLAYER_WIDTH: f64 = 480.0;
const BAR_HEIGHT: f64 = 40.0;
const SCREEN_MARGIN: f64 = 16.0;
const PLAYER_ERROR: &str = "YouTube mini oynatıcısı başlatılamadı.";

#[derive(Default)]
pub struct PipController {
    session: Mutex<PipSession>,
    closing: AtomicBool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct VideoKey {
    id: String,
    start: u32,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PipPlayback {
    request_id: u64,
    video_id: String,
    start_seconds: u32,
    resume_seconds: u32,
    dark: bool,
}

impl PipPlayback {
    fn key(&self) -> VideoKey {
        VideoKey {
            id: self.video_id.clone(),
            start: self.start_seconds,
        }
    }
}

#[derive(Default)]
struct PipSession {
    request_id: u64,
    active: Option<PipPlayback>,
    positions: VecDeque<(VideoKey, u32)>,
}

impl PipSession {
    fn open(&mut self, video_id: String, start_seconds: u32, dark: bool) {
        self.request_id += 1;
        let mut next = PipPlayback {
            request_id: self.request_id,
            video_id,
            start_seconds,
            resume_seconds: start_seconds,
            dark,
        };
        let key = next.key();
        if let Some((_, seconds)) = self.positions.iter().find(|(video, _)| *video == key) {
            next.resume_seconds = *seconds;
        }
        self.active = Some(next);
    }

    fn update_position(&mut self, request_id: u64, seconds: u32, ended: bool) {
        let Some(active) = self
            .active
            .as_ref()
            .filter(|active| active.request_id == request_id)
        else {
            return;
        };
        let key = active.key();
        self.positions.retain(|(video, _)| *video != key);
        if !ended {
            if self.positions.len() >= BOOKMARK_LIMIT {
                self.positions.pop_front();
            }
            self.positions.push_back((key, seconds));
        }
    }

    fn close(&mut self, request_id: u64) -> bool {
        if self
            .active
            .as_ref()
            .is_some_and(|active| active.request_id == request_id)
        {
            self.active = None;
            true
        } else {
            false
        }
    }
}

fn require_window(window: &WebviewWindow, label: &str) -> Result<(), String> {
    if window.label() == label {
        Ok(())
    } else {
        Err("Bu işlem yalnızca ilgili uygulama penceresinde kullanılabilir.".into())
    }
}

fn publish_state(app: &AppHandle, session: &PipSession) {
    let _ = app.emit_to(
        EventTarget::webview_window(PLAYER_LABEL),
        STATE_EVENT,
        session.active.clone(),
    );
}

async fn create_player(main: &WebviewWindow) -> Result<WebviewWindow, String> {
    let monitor = main
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| main.primary_monitor().ok().flatten());
    let (width, height) = monitor.as_ref().map_or(
        (PLAYER_WIDTH, BAR_HEIGHT + PLAYER_WIDTH * 9.0 / 16.0),
        |monitor| {
            let area = monitor.work_area();
            let scale = monitor.scale_factor();
            let available_width =
                (f64::from(area.size.width) / scale - SCREEN_MARGIN * 2.0).max(1.0);
            let available_height =
                (f64::from(area.size.height) / scale - SCREEN_MARGIN * 2.0).max(1.0);
            let width = PLAYER_WIDTH.min(available_width);
            let height = (BAR_HEIGHT + width * 9.0 / 16.0).min(available_height);
            (width, height)
        },
    );
    let player = WebviewWindowBuilder::new(
        main.app_handle(),
        PLAYER_LABEL,
        WebviewUrl::App("index.html".into()),
    )
    .title("YouTube · Inside Manager")
    .visible(false)
    .decorations(false)
    .resizable(true)
    .maximizable(false)
    .minimizable(false)
    .always_on_top(true)
    .visible_on_all_workspaces(true)
    .skip_taskbar(true)
    .accept_first_mouse(true)
    .background_color(Color(0x1c, 0x1c, 0x1e, 0xff))
    .inner_size(width, height)
    .min_inner_size(width, height)
    .build()
    .map_err(|error| {
        eprintln!("{PLAYER_ERROR} {error}");
        PLAYER_ERROR.to_string()
    })?;

    if let Some(monitor) = monitor {
        let area = monitor.work_area();
        let scale = monitor.scale_factor();
        let physical_width = (width * scale).round() as u32;
        let physical_height = (height * scale).round() as u32;
        let margin = (SCREEN_MARGIN * scale).round() as i32;
        let x = area.position.x + area.size.width.saturating_sub(physical_width) as i32 - margin;
        let y = area.position.y + area.size.height.saturating_sub(physical_height) as i32 - margin;
        let _ = player.set_position(PhysicalPosition::new(
            x.max(area.position.x),
            y.max(area.position.y),
        ));
        let _ = player.set_size(PhysicalSize::new(physical_width, physical_height));
    }

    #[cfg(windows)]
    {
        let (registered, ready) = tokio::sync::oneshot::channel();
        // Deliver the first video only after the dedicated WebView2 has its Referer hook.
        if super::chat_video::register_player_identity(&player, move || {
            let _ = registered.send(());
        })
        .is_ok()
        {
            let _ = tokio::time::timeout(std::time::Duration::from_secs(5), ready).await;
        }
    }
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
        let native_player = player.clone();
        let _ = player.run_on_main_thread(move || {
            let Ok(ptr) = native_player.ns_window() else {
                return;
            };
            // Tauri provides this live NSWindow pointer on the UI thread.
            if let Some(window) = unsafe { (ptr as *const NSWindow).as_ref() } {
                window.setCollectionBehavior(
                    window.collectionBehavior() | NSWindowCollectionBehavior::FullScreenAuxiliary,
                );
            }
        });
    }
    Ok(player)
}

#[tauri::command]
pub async fn team_chat_pip_open(
    window: WebviewWindow,
    controller: State<'_, PipController>,
    video_id: String,
    start_seconds: u32,
    dark: bool,
) -> Result<(), String> {
    require_window(&window, MAIN_LABEL)?;
    if !super::chat_video_loopback::valid_video_id(&video_id) {
        return Err("YouTube video bağlantısı geçersiz.".into());
    }
    let app = window.app_handle();
    let mut session = controller.session.lock().await;
    if controller.closing.load(Ordering::Acquire) {
        return Err(PLAYER_ERROR.into());
    }
    let player = match app.get_webview_window(PLAYER_LABEL) {
        Some(player) => player,
        None => create_player(&window).await?,
    };
    if controller.closing.load(Ordering::Acquire) {
        let _ = player.destroy();
        return Err(PLAYER_ERROR.into());
    }
    player.show().map_err(|_| PLAYER_ERROR.to_string())?;
    session.open(video_id, start_seconds, dark);
    publish_state(app, &session);
    let _ = player.set_focus();
    Ok(())
}

#[tauri::command]
pub async fn team_chat_pip_reset(
    window: WebviewWindow,
    controller: State<'_, PipController>,
) -> Result<(), String> {
    require_window(&window, MAIN_LABEL)?;
    let mut session = controller.session.lock().await;
    session.active = None;
    session.positions.clear();
    publish_state(window.app_handle(), &session);
    if let Some(player) = window.app_handle().get_webview_window(PLAYER_LABEL) {
        if player.hide().is_err() {
            let _ = player.destroy();
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn team_chat_pip_theme(
    window: WebviewWindow,
    controller: State<'_, PipController>,
    dark: bool,
) -> Result<(), String> {
    require_window(&window, MAIN_LABEL)?;
    let mut session = controller.session.lock().await;
    if let Some(active) = session.active.as_mut().filter(|active| active.dark != dark) {
        active.dark = dark;
        publish_state(window.app_handle(), &session);
    }
    Ok(())
}

#[tauri::command]
pub async fn team_chat_pip_state(
    window: WebviewWindow,
    controller: State<'_, PipController>,
) -> Result<Option<PipPlayback>, String> {
    require_window(&window, PLAYER_LABEL)?;
    Ok(controller.session.lock().await.active.clone())
}

#[tauri::command]
pub async fn team_chat_pip_progress(
    window: WebviewWindow,
    controller: State<'_, PipController>,
    request_id: u64,
    seconds: u32,
    ended: bool,
) -> Result<(), String> {
    require_window(&window, PLAYER_LABEL)?;
    controller
        .session
        .lock()
        .await
        .update_position(request_id, seconds, ended);
    Ok(())
}

#[tauri::command]
pub async fn team_chat_pip_close(
    window: WebviewWindow,
    controller: State<'_, PipController>,
    request_id: u64,
) -> Result<(), String> {
    require_window(&window, PLAYER_LABEL)?;
    let mut session = controller.session.lock().await;
    if session.close(request_id) {
        publish_state(window.app_handle(), &session);
        if window.hide().is_err() {
            let _ = window.destroy();
        }
    }
    Ok(())
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if window.label() != MAIN_LABEL
        || !matches!(
            event,
            WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed
        )
    {
        return;
    }
    if let Some(controller) = window.try_state::<PipController>() {
        controller.closing.store(true, Ordering::Release);
    }
    if let Some(player) = window.app_handle().get_webview_window(PLAYER_LABEL) {
        let _ = player.destroy();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resumes_only_the_same_link_and_clears_at_the_end() {
        let mut session = PipSession::default();
        session.open("M7lc1UVf-VE".into(), 12, true);
        session.update_position(1, 35, false);
        assert!(session.close(1));

        session.open("M7lc1UVf-VE".into(), 6, true);
        assert_eq!(session.active.as_ref().unwrap().resume_seconds, 6);
        session.open("M7lc1UVf-VE".into(), 12, true);
        assert_eq!(session.active.as_ref().unwrap().resume_seconds, 35);
        session.update_position(3, 0, true);

        session.open("M7lc1UVf-VE".into(), 12, true);
        assert_eq!(session.active.as_ref().unwrap().resume_seconds, 12);
    }

    #[test]
    fn stale_events_do_not_close_or_change_a_replacement() {
        let mut session = PipSession::default();
        session.open("M7lc1UVf-VE".into(), 0, false);
        session.open("dQw4w9WgXcQ".into(), 0, false);
        session.update_position(1, 55, false);
        assert!(!session.close(1));
        assert_eq!(session.active.as_ref().unwrap().request_id, 2);
        assert!(session.positions.is_empty());
    }

    #[test]
    fn stores_at_most_sixty_four_recent_positions() {
        let mut session = PipSession::default();
        for start in 0..=(BOOKMARK_LIMIT as u32) {
            session.open("M7lc1UVf-VE".into(), start, false);
            session.update_position(session.request_id, 120, false);
        }
        assert_eq!(session.positions.len(), BOOKMARK_LIMIT);
        session.open("M7lc1UVf-VE".into(), 0, false);
        assert_eq!(session.active.as_ref().unwrap().resume_seconds, 0);
        session.open("M7lc1UVf-VE".into(), 1, false);
        assert_eq!(session.active.as_ref().unwrap().resume_seconds, 120);
    }
}
