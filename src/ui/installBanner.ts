// The "Install Progressor on your phone" banner: which phone this is, whether to show the banner,
// and the steps for that phone. Pure logic, no React (InstallPrompt.tsx draws it). Words in
// **double stars** in a step are menu names, drawn as paths.

/** Same width as the phone layout in styles.css. */
export const PHONE_MAX_WIDTH = 700;
export const DISMISS_KEY = "progressor.installBanner.dismissed";

export type Phone = "ios-safari" | "ios-other" | "android" | "other";

/** Which phone and browser this is. iPadOS Safari reports a Mac, so a Mac with a touch screen counts as an iPad. */
export function detectPhone(userAgent: string, maxTouchPoints = 0): Phone {
  const ua = userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(ua) ? "ios-other" : "ios-safari";
  const chrome = /Chrome\//.test(ua) && !/EdgA|OPR|SamsungBrowser|Firefox|Vivaldi|DuckDuckGo/.test(ua);
  if (/Android/.test(ua) && chrome) return "android";
  return "other";
}

/** Whether to show the banner: a phone-size screen, in a browser tab (not the installed app), and not closed before. */
export function showInstallBanner(s: { width: number; standalone: boolean; dismissed: boolean }): boolean {
  return s.width <= PHONE_MAX_WIDTH && !s.standalone && !s.dismissed;
}

export interface InstallSteps {
  steps: string[];
  note?: string;
}

export function installSteps(phone: Phone): InstallSteps {
  switch (phone) {
    case "ios-safari":
      return { steps: ["Tap **Share** (the square with an arrow).", "Tap **Add to Home Screen**.", "Tap **Add**."] };
    case "ios-other":
      return {
        steps: [
          "Open this page in Safari first (newer iOS may also offer **Share › Add to Home Screen** here).",
          "Tap **Share** (the square with an arrow).",
          "Tap **Add to Home Screen**, then **Add**.",
        ],
      };
    case "android":
      return {
        steps: ["Tap **⋮** (top right).", "Tap **Install app** or **Add to Home screen**."],
        note: "Over a plain http:// address Android adds a home-screen shortcut. For the full app install, open the dashboard at its HTTPS (Tailscale) address: see **Settings › Phone and network**.",
      };
    default:
      return { steps: ["Open your browser's menu and choose **Add to Home screen**."] };
  }
}
