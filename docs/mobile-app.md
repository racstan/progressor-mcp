# The phone app (optional, Android and iPhone)

Progressor keeps working fully without it. The phone app **does not hold your plan**: it shows the dashboard of a
computer that runs Progressor, over your home Wi-Fi or [Tailscale](https://tailscale.com) when you are away. The plan
stays on the computer.

It is built from the same project as the [desktop app](desktop-app.md) (`apps/desktop`, Tauri 2). It is not in the
Play Store or the App Store and is not signed with a paid certificate: you install a file from the
[GitHub Releases page](https://github.com/racstan/progressor-mcp/releases/latest).

## What it does

- **Pairs with a computer.** The first screen scans the QR code in **Settings › Phone and network** on the computer
  (or takes the sign-in link pasted in), and signs in the same way a phone's browser does.
- **Remembers several computers** by name, with more than one address for each (the home network's and Tailscale's):
  it tries the one that worked last first. Open another computer from the button at the bottom left of the dashboard,
  or from the list of computers.
- **Says so when the computer can't be reached.** It names the addresses it tried, what to check (the computer is awake and
  Progressor is running, the phone is on the same Wi-Fi, or Tailscale is on), and tries again by itself every few seconds.
  It also notices when a computer you were using stops answering.

The sign-in link holds a secret key. It is kept inside the app and never shown on screen. **Renewing the code** in
Settings › Phone and network signs every phone out; scan the new QR code to pair again.

## Before you start (on the computer)

1. Open **Settings › Phone and network** on the computer and turn on **Open the dashboard on your network**.
2. Away from home, install Tailscale on the computer and the phone, and set up the HTTPS address as described under
   **Away from home** on that page. Plain `http://` addresses work on the home network only.

## Install on Android

1. On the phone, open the [latest release](https://github.com/racstan/progressor-mcp/releases/latest) and download
   `Progressor_<version>_android.apk`.
2. Open the file. Android asks to allow installs from this source (your browser or Files app): allow it for this install.
3. Open **Progressor** and scan the QR code. Allow the camera when asked, or paste the sign-in link instead.

To update, install the newer `.apk` over the old one; your computers are kept. (The file is signed with one key,
so updates always install over the previous version.)

## Install on iPhone

Apple only runs apps from the App Store or signed with your own Apple ID, so the `.ipa` is installed with a free tool
that signs it with your Apple ID:

1. Install [AltStore](https://altstore.io) (or [SideStore](https://sidestore.io)) on the iPhone, following its own steps.
2. Download `Progressor_<version>_ios_unsigned.ipa` from the [latest release](https://github.com/racstan/progressor-mcp/releases/latest)
   on the iPhone.
3. In AltStore, **My Apps › +**, and pick the file. It signs and installs the app.
4. Open **Progressor** and scan the QR code. Allow the camera and local network access when asked.

An app signed with a free Apple ID stops opening after 7 days unless AltStore or SideStore refreshes it (they do it in
the background when the phone can reach them).

The iPhone build is made by the release workflow on a Mac runner and has **not been tested on a real iPhone yet**.

## Build it yourself

Needs Node 22, [Rust](https://rustup.rs) and the [Tauri mobile prerequisites](https://tauri.app/start/prerequisites/).

Android (Android Studio's JDK 17+, the Android SDK and NDK 27):

```
cd apps/desktop
npm install
npx tauri android build --apk
```

The unsigned APK is in `apps/desktop/src-tauri/gen/android/app/build/outputs/apk/`. To sign it, set
`ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS` before building. Make a keystore with
`keytool -genkeypair -keystore progressor-release.keystore -alias progressor -keyalg RSA -keysize 2048 -validity 10950`,
keep it safe and never commit it.

iPhone (a Mac with Xcode): `npx tauri ios init`, then `npx tauri ios build`; see `.github/workflows/mobile.yml` for how
the unsigned `.ipa` is made.

## Release secrets

`.github/workflows/mobile.yml` runs when a version tag is pushed and needs three repository secrets:
`ANDROID_KEYSTORE_BASE64` (the keystore file as base64), `ANDROID_KEYSTORE_PASSWORD` and, optionally, `ANDROID_KEY_ALIAS`
(`progressor` by default). The desktop updater's `TAURI_SIGNING_PRIVATE_KEY` is not used by the phone app.

## Memory

The app's own window is not part of Progressor's memory budget; the core (the dashboard server on the computer) stays
within its own small budget and never needs the app.
