// "Install as an app" on the Phone and network page of Settings: the dashboard installs from the
// browser as its own app window (manifest.webmanifest and icons/ in src/ui). Words only, no setting.
import type { SettingsSection } from "./types.js";

/** Whether this page is open in the installed app's own window rather than a browser tab. */
const installed = () => typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches;

const Path = ({ children }: { children: string }) => <span className="hl hl-path">{children}</span>;

function Install() {
  return (
    <div className="install-app">
      <p>
        {installed()
          ? "You are using the installed app. "
          : "Your browser can install this dashboard as its own app, in its own window with Progressor's icon. "}
        Nothing extra is downloaded: it is the same dashboard.
      </p>
      <ul>
        <li><b>Chrome or Edge:</b> click the install icon at the right of the address bar, or <Path>⋮ › Cast, save, and share › Install page as app</Path> (Edge: <Path>… › Apps › Install this site as an app</Path>).</li>
        <li><b>Safari on a Mac:</b> <Path>File › Add to Dock</Path>.</li>
        <li><b>Phone or tablet:</b> open the dashboard at its Tailscale HTTPS address (see <i>Away from home</i> above), then <Path>Share › Add to Home Screen</Path> on iPhone and iPad, or <Path>⋮ › Add to Home screen</Path> on Android. Phones install only from an HTTPS address.</li>
      </ul>
      <p>
        <b>Desktop app (optional):</b> Windows, macOS and Linux installers are on the{" "}
        <a href="https://github.com/racstan/progressor-mcp/releases/latest" target="_blank" rel="noreferrer">GitHub Releases page</a>.
        It shows this dashboard in its own window, with a tray icon, an optional start at login and system notifications. It is not
        code-signed, and it uses more memory than a browser tab. Progressor works fully without it.
      </p>
      <p>
        <b>Phone app (optional):</b> an Android app (<Path>.apk</Path>) and an iPhone app (<Path>.ipa</Path>, installed with AltStore or SideStore) are on the same{" "}
        <a href="https://github.com/racstan/progressor-mcp/releases/latest" target="_blank" rel="noreferrer">GitHub Releases page</a>.
        It does not keep a plan itself: scan the QR code above to pair it with this computer, and it shows this dashboard over your home
        network or Tailscale. The steps are in <Path>docs/mobile-app.md</Path>. It is not in the Play Store or the App Store. Progressor works fully without it.
      </p>
    </div>
  );
}

export const installSection: SettingsSection = {
  id: "install",
  group: "network",
  title: "Install as an app",
  Component: Install,
  reset: () => undefined,
  resettable: false,
};
