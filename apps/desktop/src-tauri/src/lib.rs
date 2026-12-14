//! The optional Progressor desktop app: the dashboard in its own window.
//! Progressor itself (the background process on port 4747) is separate and works without this app.

use std::net::{SocketAddr, TcpStream};
use std::time::Duration;
use tauri::{Manager, Url};

/// Where the dashboard is served.
const DASHBOARD: &str = "http://localhost:4747";

/// Whether something answers on the dashboard's port.
fn dashboard_is_up() -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], 4747).into();
    TcpStream::connect_timeout(&addr, Duration::from_millis(400)).is_ok()
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .setup(|app| {
            let window = app.get_webview_window("main").expect("main window");
            // The window starts on the bundled page; go to the dashboard once it answers.
            std::thread::spawn(move || {
                if dashboard_is_up() {
                    let _ = window.navigate(Url::parse(DASHBOARD).expect("dashboard url"));
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the Progressor app");
}
