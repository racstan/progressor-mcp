// A dismissible banner on phone-size screens in a browser tab: how to put Progressor on the home screen.
// Where the browser offers it (Android over HTTPS) it shows an Install button. Never shows on a wide
// screen or in the installed app; closing it is remembered on this device.
import { useEffect, useState } from "react";
import { DISMISS_KEY, detectPhone, installSteps, showInstallBanner } from "./installBanner.js";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const read = () => {
  try { return localStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
};
const standalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const phoneSize = () => window.innerWidth;

/** Text with **menu names** drawn as paths. */
const Rich = ({ text }: { text: string }) => (
  <>
    {text.split("**").map((part, i) => (i % 2 ? <span key={i} className="hl hl-path">{part}</span> : part))}
  </>
);

export function InstallPrompt() {
  const [dismissed, setDismissed] = useState(read);
  const [width, setWidth] = useState(phoneSize);
  const [prompt, setPrompt] = useState<InstallPromptEvent>();
  useEffect(() => {
    const resize = () => setWidth(phoneSize());
    const before = (e: Event) => { e.preventDefault(); setPrompt(e as InstallPromptEvent); };
    const done = () => close();
    window.addEventListener("resize", resize);
    window.addEventListener("beforeinstallprompt", before);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("beforeinstallprompt", before);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  const close = () => {
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch { /* private mode: it just comes back next visit */ }
    setDismissed(true);
  };
  if (!showInstallBanner({ width, standalone: standalone(), dismissed })) return null;

  const { steps, note } = installSteps(detectPhone(navigator.userAgent, navigator.maxTouchPoints));
  const install = async () => {
    if (!prompt) return;
    await prompt.prompt();
    const choice = await prompt.userChoice.catch(() => undefined);
    setPrompt(undefined);
    if (choice?.outcome === "accepted") close();
  };

  return (
    <section className="install-banner" aria-label="Install Progressor on your phone">
      <div className="install-banner-text">
        <b>Install Progressor on your phone</b>
        <span>It opens like an app, full screen, from your home screen.</span>
        {prompt ? (
          <button className="btn small" onClick={() => void install()}>Install</button>
        ) : (
          <>
            <ol>{steps.map((s) => <li key={s}><Rich text={s} /></li>)}</ol>
            {note && <span className="install-banner-note"><Rich text={note} /></span>}
          </>
        )}
      </div>
      <button className="install-banner-close" onClick={close} aria-label="Close and don't show again" title="Close">×</button>
    </section>
  );
}
