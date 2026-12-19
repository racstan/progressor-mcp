//! The optional Progressor desktop app: the dashboard in its own window.
//! Progressor itself (the background process on port 4747) is separate and works without this app.
//! Phones use the dashboard itself, installed from the browser to the home screen; there is no phone app.

mod start;

use std::time::Duration;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Url, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_updater::UpdaterExt;

/// Where the dashboard is served.
const DASHBOARD: &str = "http://localhost:4747";

/// Turns the dashboard's pop-ups into native notifications.
const NOTIFY_JS: &str = include_str!("notify.js");

/// Starts Progressor if needed, then shows the dashboard, or the can't-start page.
fn open_dashboard(app: AppHandle) {
    std::thread::spawn(move || {
        let Some(window) = app.get_webview_window("main") else { return };
        if start::ensure_running(Duration::from_secs(20)) {
            let _ = window.navigate(Url::parse(DASHBOARD).expect("dashboard url"));
        } else {
            let _ = window.eval("show('failed')");
        }
    });
}

#[tauri::command]
fn retry(app: AppHandle) {
    open_dashboard(app);
}

/// Installs a newer app from the latest GitHub Release, if there is one, and restarts.
fn check_for_update(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let Ok(updater) = app.updater() else { return };
        if let Ok(Some(update)) = updater.check().await {
            if update.download_and_install(|_, _| {}, || {}).await.is_ok() {
                app.restart();
            }
        }
    });
}

fn show_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .invoke_handler(tauri::generate_handler![retry])
        .on_window_event(|window, event| {
            // Closing the window leaves the app in the tray, so notifications keep coming.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(|app| {
            tauri::WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?
                .initialization_script(NOTIFY_JS)
                .build()?;
            let on_login = app.autolaunch().is_enabled().unwrap_or(false);
            let open = MenuItem::with_id(app, "open", "Open Progressor", true, None::<&str>)?;
            let login = CheckMenuItem::with_id(app, "login", "Start at login", true, on_login, None::<&str>)?;
            let update = MenuItem::with_id(app, "update", "Check for updates", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &PredefinedMenuItem::separator(app)?, &login, &update, &quit])?;
            let login_item = login.clone();
            TrayIconBuilder::new()
                .icon(app.default_window_icon().expect("window icon").clone())
                .tooltip("Progressor")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id().as_ref() {
                    "open" => show_window(app),
                    "update" => check_for_update(app.clone()),
                    "quit" => app.exit(0),
                    "login" => {
                        let manager = app.autolaunch();
                        let _ = if manager.is_enabled().unwrap_or(false) { manager.disable() } else { manager.enable() };
                        let _ = login_item.set_checked(manager.is_enabled().unwrap_or(false));
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_window(tray.app_handle());
                    }
                })
                .build(app)?;
            open_dashboard(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the Progressor app");
}
