//! The optional Progressor desktop app: the dashboard in its own window.
//! Progressor itself (the background process on port 4747) is separate and works without this app.
//! On a phone (Android, iOS) the same project builds the phone app: it never holds a plan, it shows a
//! paired computer's dashboard (see ui/phone.html), so the tray, start at login, the updater and the
//! window's remembered size are desktop-only.

mod reach;
#[cfg(desktop)]
mod start;

#[cfg(desktop)]
use std::time::Duration;
#[cfg(desktop)]
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
#[cfg(desktop)]
use tauri::{AppHandle, Manager, Url, WindowEvent};
#[cfg(desktop)]
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
#[cfg(desktop)]
use tauri_plugin_updater::UpdaterExt;

/// Where the dashboard is served.
#[cfg(desktop)]
const DASHBOARD: &str = "http://localhost:4747";

/// Turns the dashboard's pop-ups into native notifications.
#[cfg(desktop)]
const NOTIFY_JS: &str = include_str!("notify.js");

#[cfg(desktop)]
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

#[cfg(desktop)]
#[tauri::command]
fn retry(app: AppHandle) {
    open_dashboard(app);
}

#[cfg(desktop)]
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

#[cfg(desktop)]
fn show_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Whether a paired computer answers at a sign-in link's address (the phone app's can't-reach screen).
#[tauri::command]
async fn reach(link: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || reach::answers(&link, std::time::Duration::from_secs(4)))
        .await
        .unwrap_or(false)
}

#[cfg(desktop)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .invoke_handler(tauri::generate_handler![retry, reach])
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

/// Where the phone app's own first page is, so a computer's dashboard can lead back to it.
#[cfg(mobile)]
const PHONE_HOME: &str = if cfg!(target_os = "android") { "http://tauri.localhost/phone.html" } else { "tauri://localhost/phone.html" };

/// Runs in a computer's dashboard on the phone: a button back to the list of computers, and a check that
/// the computer still answers (phone_remote.js).
#[cfg(mobile)]
const REMOTE_JS: &str = include_str!("phone_remote.js");

#[cfg(mobile)]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_barcode_scanner::init())
        .invoke_handler(tauri::generate_handler![reach])
        .setup(|app| {
            tauri::WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?
                .initialization_script(REMOTE_JS.replace("__PHONE_HOME__", PHONE_HOME))
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the Progressor app");
}
