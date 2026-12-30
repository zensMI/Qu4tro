mod archive;
mod checksum;
mod commands;
mod db;
mod engine;
mod journal;
mod media;
mod perf;
mod telegram;
mod types;

// Nome técnico do binário: vakum

use engine::executor::JobManager;
use telegram::TelegramState;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::Manager;
use std::sync::atomic::{AtomicBool, Ordering};

/// True only after the tray icon was created. Without it the window close
/// keeps its normal behavior, so the user never loses the window.
static TRAY_READY: AtomicBool = AtomicBool::new(false);

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Item 68: tray icon with a quick menu.
fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Mostrar janela", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let mut builder = TrayIconBuilder::with_id("vakum-tray")
        .tooltip("Vakum")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    TRAY_READY.store(true, Ordering::SeqCst);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // Item 68: with a tray icon the window hides instead of closing.
                if TRAY_READY.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            let _ = setup_tray(app);
            let _handle = app.handle().clone();
            let _ = crate::db::init_db(&crate::db::default_path());
            crate::perf::load_settings();
            // Item 99: a job left as running did not survive the last session.
            let _ = crate::journal::mark_interrupted();
            let logical = std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(4);
            let _ = rayon::ThreadPoolBuilder::new()
                .num_threads(logical)
                .build_global();
            // Item 124: load FFmpeg in the background before the first job.
            crate::perf::prewarm();
            app.manage(JobManager::new());
            app.manage(TelegramState::new());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::analyze,
            commands::start_job,
            commands::cancel_job,
            commands::load_history,
            commands::save_history,
            commands::clear_history,
            commands::prune_history,
            commands::import_history,
            commands::read_logs,
            commands::clear_logs,
            commands::disk_space,
            commands::open_path,
            commands::perf_settings,
            commands::perf_save_settings,
            commands::hardware_info,
            commands::run_benchmark,
            commands::probe_cache_clear,
            commands::probe_cache_count,
            commands::verify_outputs,
            commands::journal_list,
            commands::journal_interrupted,
            commands::journal_discard,
            commands::journal_clear,
            commands::resume_job,
            commands::prepare_delivery_folder,
            commands::generate_delivery_zip,
            commands::clear_temp_files,
            commands::generate_thumbnail,
            commands::check_existing_output,
            commands::list_output_files,
            commands::file_info,
            commands::resize_image,
            commands::read_image_metadata,
            commands::strip_image_metadata,
            commands::cache_preview,
            commands::is_file_processed,
            commands::mark_file_processed,
            commands::transfer_with_verify,
            commands::clear_processed_cache,
            commands::extract_frame,
            commands::media_preview,
            commands::savings_report,
            commands::recommended_profile,
            commands::list_plugins,
            commands::run_plugin,
            telegram::telegram_config,
            telegram::telegram_save_config,
            telegram::telegram_check,
            telegram::telegram_manifest,
            telegram::telegram_send,
            telegram::telegram_uploads,
            telegram::telegram_clear_uploads,
            telegram::mtproto_login_start,
            telegram::mtproto_login_code,
            telegram::mtproto_login_password,
            telegram::mtproto_status,
        ]);

    app.run(tauri::generate_context!())
        .expect("erro ao iniciar o Tauri");
}
