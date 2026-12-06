use tauri::{AppHandle, Manager, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2_22, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT,
    COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_DOCUMENT,
};
use webview2_com::{take_pwstr, WebResourceRequestedEventHandler};
use windows::core::{w, Interface, HSTRING, PWSTR};

const PLAYER_PREFIX: &str = "https://www.youtube-nocookie.com/embed/";

pub(super) fn identify_youtube_embed(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if let Err(error) = register_player_identity(&window, || {}) {
        eprintln!("YouTube oynatıcısı başlatılamadı: {error}");
    }
}

pub(super) fn register_player_identity(
    window: &WebviewWindow,
    ready: impl FnOnce() + Send + 'static,
) -> tauri::Result<()> {
    let identity = HSTRING::from(format!(
        "https://{}/",
        window.app_handle().config().identifier
    ));
    window.with_webview(move |webview| {
        // WebView2 invokes registration and subsequent request callbacks on its UI thread.
        if let Err(error) = unsafe { register_youtube_referrer(webview, identity) } {
            eprintln!("YouTube oynatıcı kimliği ayarlanamadı: {error}");
        }
        ready();
    })
}

unsafe fn register_youtube_referrer(
    webview: tauri::webview::PlatformWebview,
    identity: HSTRING,
) -> windows::core::Result<()> {
    let webview = webview.controller().CoreWebView2()?;
    let filter = HSTRING::from(format!("{PLAYER_PREFIX}*"));
    if let Ok(with_frame_support) = webview.cast::<ICoreWebView2_22>() {
        with_frame_support.AddWebResourceRequestedFilterWithRequestSourceKinds(
            &filter,
            COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT,
            COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_DOCUMENT,
        )?;
    } else {
        webview
            .AddWebResourceRequestedFilter(&filter, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT)?;
    }
    let mut registration = 0;
    webview.add_WebResourceRequested(
        &WebResourceRequestedEventHandler::create(Box::new(move |_, event| {
            if let Some(event) = event {
                let request = event.Request()?;
                let mut uri = PWSTR::null();
                request.Uri(&mut uri)?;
                if take_pwstr(uri).starts_with(PLAYER_PREFIX) {
                    request.Headers()?.SetHeader(w!("Referer"), &identity)?;
                }
            }
            Ok(())
        })),
        &mut registration,
    )
}
