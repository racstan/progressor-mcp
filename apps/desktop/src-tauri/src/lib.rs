//! The optional Progressor desktop app: the dashboard in its own window.
//! Progressor itself (the background process on port 4747) is separate and works without this app.

mod start;

use std::time::Duration;
use tauri::{AppHandle, Manager, Url};

/// Where the dashboard is served.
const DASHBOARD: &str = "http://localhost:4747";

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

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .invoke_handler(tauri::generate_handler![retry])
        .setup(|app| {
            open_dashboard(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the Progressor app");
}
