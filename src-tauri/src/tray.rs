//! Arka planda çalışma: sistem tepsisi simgesi ve "kapatınca tepside kal" davranışı (Aşama 5).
//!
//! Günlük görev hatırlatıcısı uygulama penceresi kapalıyken de bildirim gönderebilsin diye
//! pencere kapatıldığında uygulama sonlanmaz, gizlenir; tepsi simgesinden geri açılır ya da
//! "Çıkış" ile gerçekten kapatılır. Davranış ayara bağlıdır (`set_background_mode`): ayar
//! kapalıyken pencereyi kapatmak eskisi gibi uygulamayı kapatır.

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, Window, WindowEvent};

const MAIN_LABEL: &str = "main";
/// Pencere tepsiye gizlendi / tepsiden geri açıldı. Ön yüz açılış animasyonu için dinler.
const HIDDEN_EVENT: &str = "main-hidden";
const SHOWN_EVENT: &str = "main-shown";
/// Bilgisayar açılışında kendiliğinden başlatıldığında verilen bağımsız değişken.
pub const AUTOSTART_ARG: &str = "--autostart";

#[derive(Default)]
pub struct Background {
    /// Pencere kapatılınca tepside kal. Ön yüz açılışta ve ayar değişince bildirir.
    keep: AtomicBool,
    /// Tepsi menüsünden "Çıkış" seçildi: kapatma isteği artık engellenmez.
    quitting: AtomicBool,
}

/// Ayarın veritabanındaki anahtarı. Ön yüz hazır olmadan pencere kapatılırsa da (açılışta
/// başlatma, giriş ekranı) son seçim geçerli olsun diye burada da saklanır.
const SETTING: &str = "background_mode";

/// Ön yüz, hatırlatıcı ayarına göre arka planda çalışmayı açar ya da kapatır.
#[tauri::command]
pub fn set_background_mode(state: State<'_, Background>, app: State<'_, crate::commands::AppState>, enabled: bool) {
    state.keep.store(enabled, Ordering::Release);
    if let Ok(conn) = app.conn.lock() {
        let _ = seo_core::db::set_setting(&conn, SETTING, if enabled { "1" } else { "0" });
    }
}

/// Açılışta son seçimi yükler. Hiç seçim yoksa hatırlatıcının varsayılanı geçerlidir: açık.
pub fn restore(app: &AppHandle, saved: Option<&str>) {
    if let Some(state) = app.try_state::<Background>() {
        state.keep.store(saved != Some("0"), Ordering::Release);
    }
}

/// Ana pencereyi gösterir ve öne getirir (tepsi tıklaması, ikinci kez başlatma).
///
/// Pencere gizliyken açıldıysa ön yüze haber verilir: açılış animasyonu yeniden oynar.
pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_LABEL) {
        let was_hidden = !window.is_visible().unwrap_or(true);
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        if was_hidden {
            let _ = window.emit(SHOWN_EVENT, ());
        }
    }
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    app.manage(Background::default());
    let open = MenuItem::with_id(app, "open", "Inside Manager'ı aç", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Inside Manager")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "quit" => {
                if let Some(state) = app.try_state::<Background>() {
                    state.quitting.store(true, Ordering::Release);
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;

    // Bilgisayar açılışında başlatıldıysa pencere açılmaz; uygulama tepside bekler.
    if std::env::args().any(|arg| arg == AUTOSTART_ARG) {
        if let Some(window) = app.get_webview_window(MAIN_LABEL) {
            let _ = window.hide();
        }
    }
    Ok(())
}

/// Ana pencere kapatılmak istenirse ve arka planda çalışma açıksa pencereyi gizler.
/// `true` dönerse kapatma engellenmiştir; çağıran kapanış işlerini yapmamalıdır.
pub fn hide_on_close(window: &Window, event: &WindowEvent) -> bool {
    let WindowEvent::CloseRequested { api, .. } = event else { return false };
    if window.label() != MAIN_LABEL {
        return false;
    }
    let Some(state) = window.try_state::<Background>() else { return false };
    if !state.keep.load(Ordering::Acquire) || state.quitting.load(Ordering::Acquire) {
        return false;
    }
    api.prevent_close();
    let _ = window.hide();
    let _ = window.emit(HIDDEN_EVENT, ());
    true
}
