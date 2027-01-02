// The "Phone and network" page of Settings: the dashboard on this computer's network too, so a phone,
// tablet or other computer on the same network can open it (src/dashboard/network.ts). Off until
// turned on. On this computer it shows the addresses (home network or Tailscale), a QR code that signs
// a device in, and the code to type; on another device only the addresses. With Tailscale on this
// computer it also shows its .ts.net name and the HTTPS address of tailscale serve (tailscale.ts).
import { useEffect, useState } from "react";
import { type NetworkView, getJson, newNetworkCode } from "../data.js";
import { Choice } from "../Menus.js";
import type { SettingsContext, SettingsSection } from "./types.js";

const OFF_NOTE = "Off. Only this computer can open the dashboard.";
const WARNING =
  "Anyone with the code or the QR code can see and change your plans from this network. Turn this on only at home or on another network you trust, not on public Wi-Fi.";

function Network({ ctx }: { ctx: SettingsContext }) {
  const enabled = (ctx.computer?.settings as { network?: { enabled: boolean } } | undefined)?.network?.enabled;
  const [view, setView] = useState<NetworkView>();
  const [qrFor, setQrFor] = useState<"home" | "tailscale">("home");
  useEffect(() => {
    let gone = false;
    // the listeners follow the setting a moment after it is saved, so ask again shortly after
    const ask = () => void getJson<NetworkView>("/api/network").then((v) => !gone && v && setView(v));
    ask();
    const again = setTimeout(ask, 800);
    return () => {
      gone = true;
      clearTimeout(again);
    };
  }, [enabled]);
  if (ctx.computer === null || enabled === undefined)
    return <p className="muted">Opening the dashboard on other devices needs a newer dashboard. Restart Progressor to get it.</p>;
  const here = view?.here ?? true;
  // the QR code for the home network or for Tailscale; a choice only when there are both
  const both = !!view?.qr && !!view.tailscale?.qr;
  const shown = both ? qrFor : view?.qr ? "home" : "tailscale";
  const qr = shown === "tailscale" ? view?.tailscale?.qr : view?.qr;
  const save = (on: boolean) => ctx.save("network", { enabled: on }).catch((e: Error) => ctx.toast(e.message));
  const signOutAll = async () => {
    if (!confirm("Make a new code? Every phone, tablet and other computer is signed out and has to sign in again.")) return;
    try {
      setView(await newNetworkCode());
      ctx.toast("New code made. Every other device is signed out.");
    } catch (e) {
      ctx.toast((e as Error).message);
    }
  };

  return (
    <div className="network">
      <label className="option">
        <input type="checkbox" checked={enabled} disabled={!here}
          onChange={(e) => (e.target.checked || confirm("Turn it off? Phones, tablets and other computers can no longer open the dashboard.")) && void save(e.target.checked)} />
        <span>
          <b>Open this dashboard on my phone, tablet or other computers</b>
          <small>{enabled ? "On. Devices on the same network open it at the address below and sign in once." : OFF_NOTE}</small>
        </span>
      </label>
      {!here && <p className="muted">You are on another device. This can only be changed on the computer that runs Progressor.</p>}
      {enabled && view && (
        <>
          {view.addresses.length === 0 ? (
            <p className="network-none" role="status">This computer is not on a network right now. The addresses show here once it is.</p>
          ) : (
            <div className="network-addresses">
              <p>Open {view.addresses.length > 1 ? "one of these addresses" : "this address"} on the other device:</p>
              <ul>
                {view.addresses.map((a) => (
                  <li key={a.url}>
                    <code>{a.url}</code>{" "}
                    <span className="network-kind">{a.kind === "tailscale" ? "Tailscale: works away from home" : "Home network"}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {here && view.code && (
            <div className="network-pair">
              {qr && (
                <figure className="network-qr">
                  {both && (
                    <Choice value={shown} onChange={setQrFor}
                      options={[{ value: "home", label: "Home network" }, { value: "tailscale", label: "Tailscale" }]} />
                  )}
                  {/* the picture is made by the dashboard's own server (network.ts qrSvg), never from what someone typed */}
                  <div className="network-qr-image" aria-label={`QR code that opens the dashboard ${shown === "tailscale" ? "over Tailscale" : "on the home network"} and signs the device in`} role="img"
                    dangerouslySetInnerHTML={{ __html: qr }} />
                  <figcaption>
                    {shown === "tailscale"
                      ? "Scan it with a phone or tablet that has the Tailscale app on: it opens the dashboard anywhere and signs the device in."
                      : "Scan it with the phone's or tablet's camera: it opens the dashboard and signs the device in."}
                  </figcaption>
                </figure>
              )}
              <div className="network-code">
                <span>Or type this code on the other device</span>
                <strong aria-label={`Code ${view.code.split("").join(" ")}`}>{view.code}</strong>
                <small>Each device stays signed in for a year.</small>
              </div>
            </div>
          )}
          <p className="phone-warning" role="note"><b>Only on networks you trust.</b> {WARNING}</p>
          {here && (
            <div className="phone-actions">
              <button className="btn ghost small" onClick={() => void signOutAll()}>Sign every device out (new code)</button>
            </div>
          )}
        </>
      )}
      <AwayFromHome enabled={!!enabled} view={view} />
    </div>
  );
}

/**
 * Away from home (Tailscale): always shown, so the way to open the dashboard from anywhere can be found
 * whether or not Tailscale is on this computer yet; what it says follows where things stand.
 */
function AwayFromHome({ enabled, view }: { enabled: boolean; view: NetworkView | undefined }) {
  return (
    <section className="network-away" aria-labelledby="network-away-title">
      <h4 id="network-away-title">Away from home (Tailscale)</h4>
      {!enabled ? (
        <p className="muted">
          With <a href="https://tailscale.com/download" target="_blank" rel="noopener noreferrer">Tailscale</a> on this computer and your phone, you can open the dashboard from anywhere, not just on your home network. Turn on the option above first.
        </p>
      ) : !view ? null : view.tailscale ? (
        <TailscaleNames ts={view.tailscale} />
      ) : (
        <p className="muted">
          Tailscale isn't running on this computer. To open the dashboard from anywhere, install{" "}
          <a href="https://tailscale.com/download" target="_blank" rel="noopener noreferrer">Tailscale</a> here and on your phone and sign in to the same account on both. Its address, name and QR code then show here by themselves.
        </p>
      )}
    </section>
  );
}

/** This computer's Tailscale name, and the HTTPS address when tailscale serve passes it on (or how to set that up). */
function TailscaleNames({ ts }: { ts: NonNullable<NetworkView["tailscale"]> }) {
  const port = new URL(ts.url).port || "80";
  return (
    <div className="network-addresses network-tailscale">
      <p>Tailscale is on. A device signed in to your Tailscale account can open the dashboard at the Tailscale address above, or by this computer's name, at home or away:</p>
      <ul>
        <li><code>{ts.url}</code> <span className="network-kind">Tailscale name</span></li>
        {ts.https && <li><code>{ts.https}</code> <span className="network-kind">Tailscale HTTPS (tailscale serve)</span></li>}
      </ul>
      {ts.funnel ? (
        <p className="phone-warning" role="note">
          <b>Funnel is on for this address,</b> which puts it on the public internet. The dashboard does not answer through Funnel; turn Funnel off to use the HTTPS address.
        </p>
      ) : (
        !ts.https && <p className="muted">For an HTTPS address, run <code>tailscale serve --bg {port}</code> on this computer.</p>
      )}
    </div>
  );
}

export const networkSection: SettingsSection = {
  id: "network",
  group: "connections", feature: "network",
  title: "Phone, tablet and other computers",
  Component: Network,
  reset: (ctx) => (ctx.computer === null ? undefined : ctx.resetComputer("network")),
};
