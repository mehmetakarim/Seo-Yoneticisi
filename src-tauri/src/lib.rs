#[cfg(desktop)]
mod chat_pip;
#[cfg(windows)]
mod chat_video;
mod chat_video_loopback;
mod commands;
#[cfg(desktop)]
mod tray;

use commands::AppState;
use seo_core::db;
use std::sync::Mutex;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Uygulama tepsideyken yeniden başlatılırsa ikinci bir kopya açılmaz, mevcut pencere öne gelir.
    // Geliştirme derlemesinde kapalı: kurulu sürümle aynı kimliği paylaştığı için onu öne getirip
    // kendisi kapanırdı.
    #[cfg(all(desktop, not(debug_assertions)))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| tray::show_main(app)));
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![tray::AUTOSTART_ARG]),
        ));
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .on_window_event(|_window, _event| {
            // Pencere tepsiye gizlendiyse kapanış işleri (mini oynatıcıyı kapatmak) yapılmaz.
            #[cfg(desktop)]
            if !tray::hide_on_close(_window, _event) {
                chat_pip::on_window_event(_window, _event);
            }
        })
        .setup(|app| {
            #[cfg(windows)]
            chat_video::identify_youtube_embed(app.handle());

            // Faz 10: güncelleme eklentileri yalnızca masaüstünde
            #[cfg(desktop)]
            {
                app.manage(chat_pip::PipController::default());
                tray::setup(app.handle())?;
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())
                    .expect("updater eklentisi yüklenemedi");
                app.handle()
                    .plugin(tauri_plugin_process::init())
                    .expect("process eklentisi yüklenemedi");
            }

            let dir = app
                .path()
                .app_data_dir()
                .expect("uygulama veri klasörü bulunamadı");
            std::fs::create_dir_all(&dir).expect("veri klasörü oluşturulamadı");
            let db_path = dir.join("seo-yoneticisi.db");
            let conn = db::open(&db_path).expect("veritabanı hazırlanamadı");
            // Uygulama seans açıkken kapatılmışsa o seans ölçüm değil (bkz. focus.rs).
            commands::close_stale_session(&conn);

            // Pencere çerçevesini kayıtlı temayla açılışta hizala — ilk karede doğru renk.
            let kayitli = db::get_setting(&conn, "theme").ok().flatten();
            commands::apply_window_theme(app.handle(), kayitli.as_deref());
            #[cfg(desktop)]
            tray::restore(app.handle(), db::get_setting(&conn, "background_mode").ok().flatten().as_deref());

            app.manage(AppState {
                conn: Mutex::new(conn),
                db_path,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            #[cfg(desktop)]
            chat_pip::team_chat_pip_open,
            #[cfg(desktop)]
            chat_pip::team_chat_pip_reset,
            #[cfg(desktop)]
            chat_pip::team_chat_pip_theme,
            #[cfg(desktop)]
            chat_pip::team_chat_pip_state,
            #[cfg(desktop)]
            chat_pip::team_chat_pip_progress,
            #[cfg(desktop)]
            chat_pip::team_chat_pip_close,
            #[cfg(desktop)]
            tray::set_background_mode,
            chat_video_loopback::team_chat_video_embed,
            commands::sync_feed,
            commands::get_last_sync,
            commands::list_products,
            commands::list_team_products,
            commands::get_team_product,
            commands::get_product,
            commands::set_target_keyword,
            commands::save_meta_draft,
            commands::mark_meta_done,
            commands::mark_feed_reviewed,
            commands::get_feed_diff,
            commands::team_chat_link_preview,
            commands::save_chat_attachment,
            commands::seed_metric_history,
            commands::team_metric_outbox,
            commands::gsc_snapshot_window,
            commands::team_gsc_seed_windows,
            commands::queue_team_gsc_snapshot,
            commands::get_outcome_summary,
            commands::get_outcome_badges,
            commands::get_product_timeline,
            commands::compare_product_query,
            commands::summarize_team_query,
            commands::get_today_queue,
            commands::start_focus_session,
            commands::resolve_focus_item,
            commands::end_focus_session,
            commands::get_focus_state,
            commands::get_focus_calibration,
            commands::set_focus_durations,
            commands::has_lockable_item,
            commands::get_eol_decisions,
            commands::save_eol_decision,
            commands::delete_eol_decision,
            commands::export_redirect_csv,
            // --- CRM ince dilim (Faz C) ---
            commands::list_contacts,
            commands::get_contact,
            commands::save_contact,
            commands::archive_contact,
            commands::get_contact_events,
            commands::add_contact_event,
            commands::list_contact_tags,
            commands::set_contact_tags,
            commands::get_contact_products,
            commands::contacts_of_product,
            commands::link_contact_product,
            commands::unlink_contact_product,
            commands::preview_contact_csv,
            commands::import_contacts_csv,
            commands::get_silence_state,
            commands::set_silence_days,
            // --- Teklif (Faz T) ---
            commands::list_quotes,
            commands::calculate_team_quotes,
            commands::prepare_team_catalog_line,
            commands::render_team_quote,
            commands::export_team_quote_html,
            commands::get_quote,
            commands::create_quote,
            commands::save_quote,
            commands::delete_quote,
            commands::add_quote_item_from_catalog,
            commands::add_quote_item_manual,
            commands::update_quote_item,
            commands::delete_quote_item,
            commands::set_quote_status,
            commands::snapshot_quote,
            commands::get_quote_defaults,
            commands::set_quote_defaults,
            commands::render_quote,
            commands::export_quote_html,
            commands::quote_summary,
            commands::quotes_of_contact,
            commands::dismiss_queue_item,
            commands::complete_queue_item,
            commands::restore_queue_item,
            commands::restore_queue_items,
            commands::get_jsonld,
            commands::get_team_jsonld,
            commands::mark_details_done,
            commands::generate_meta,
            commands::generate_shared_product_meta,
            commands::preview_team_gemini_meta,
            commands::generate_details,
            commands::generate_shared_details,
            commands::check_images,
            commands::save_tech_source,
            commands::structure_tech_specs,
            commands::structure_shared_tech_specs,
            commands::restore_shared_tech_version,
            commands::shared_tech_table_html,
            commands::save_tech_specs,
            commands::tech_table_html,
            commands::mark_tech_done,
            commands::restore_tech_version,
            commands::restore_meta_version,
            commands::restore_shared_product_meta,
            commands::restore_details_version,
            commands::restore_shared_details_version,
            commands::test_ideasoft,
            commands::test_and_save_ideasoft_connection,
            commands::ideasoft_preview,
            commands::ideasoft_push,
            commands::ideasoft_pull_keyword,
            commands::ideasoft_tech_text,
            commands::ideasoft_shared_payload,
            commands::research_seo,
            commands::analyze_opportunities,
            commands::get_opportunity_cache,
            commands::suggest_eol_successor,
            commands::sync_ideasoft_catalog,
            commands::store_ideasoft_catalog,
            commands::sync_store_pages,
            commands::local_health,
            commands::remote_health,
            commands::device_gemini_health,
            commands::get_store_page,
            commands::create_store_page,
            commands::publish_store_page,
            commands::list_store_pages,
            commands::generate_store_page,
            commands::save_store_page_draft,
            commands::push_store_page,
            commands::lookup_catalog,
            commands::search_live_products,
            commands::assistant_ask,
            commands::list_chat_sessions,
            commands::get_chat_session,
            commands::save_chat_session,
            commands::delete_chat_session,
            commands::delete_all_chat_sessions,
            commands::preview_canonical,
            commands::apply_canonical,
            commands::needs_setup,
            commands::mark_setup_done,
            commands::get_settings,
            commands::save_settings,
            commands::set_gsc_service_account,
            commands::clear_gsc_service_account,
            commands::set_theme,
            commands::test_feed_url,
            commands::test_gemini_key,
            commands::get_model_chains,
            commands::set_model_chains,
            commands::list_gemini_models,
            commands::probe_gemini_model,
            commands::gemini_usage,
            commands::test_capsolver_key,
            commands::test_gsc_credentials,
            commands::export_db,
            commands::read_team_backup,
            commands::compare_seo_backup,
            commands::read_team_session,
            commands::write_team_session,
            commands::team_cache,
            commands::import_db,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
