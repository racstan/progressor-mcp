# The desktop app (optional)

Progressor keeps working fully without it: the dashboard opens in any browser at `http://localhost:23682`, and
it can be installed from the browser as its own window (Settings › Phone and network › Install as an app).
The desktop app is for people who would rather have a real app window.

## What it does

- Shows the dashboard in its own window and remembers the window's size and position.
- Starts Progressor's background process when it is not running (`progressor-mcp start --background`, or through
  `npx` when it is not installed). If that fails, it shows the command to run in a terminal and a **Try again** button.
- A tray (menu bar) icon with **Open Progressor**, **Start at login** (off until you turn it on), **Check for updates** and **Quit**.
  Closing the window leaves the app in the tray.
- The dashboard's pop-ups (Settings › Notifications) appear as your system's own notifications.

## Install

Download the installer for your system from the [GitHub Releases page](https://github.com/racstan/progressor-mcp/releases/latest):
`.msi` or `-setup.exe` (Windows), `.dmg` (macOS), `.AppImage`, `.deb` or `.rpm` (Linux).

The installers are **not code-signed** and are not in any app store, so Windows SmartScreen and macOS Gatekeeper warn the
first time (Windows: **More info › Run anyway**; macOS: right-click the app › **Open**).

## Memory

The app's own window is a web view, so it uses more memory than a browser tab (about 30 to 40 MB on Windows, more with the
dashboard open). Progressor's background process stays within its own small budget either way, and it never needs the app.

## Build it yourself

Needs Node 22 and [Rust](https://rustup.rs), plus the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```
cd apps/desktop
npm install
npx tauri build
```

Releases are built by `.github/workflows/desktop.yml` when a version tag is pushed. The updater needs the repository secret
`TAURI_SIGNING_PRIVATE_KEY` (the updater's own key, not code signing); its public key is in `apps/desktop/src-tauri/tauri.conf.json`.
