// The "Phone and network" page of Settings: the dashboard on this computer's network too, so a phone,
// tablet or other computer on the same network can open it (src/dashboard/network.ts). Off until
// turned on. On this computer it shows the addresses, a QR code that signs a device in, and the code
// to type; on another device only the addresses.
import { useEffect, useState } from "react";
import { type NetworkView, getJson, newNetworkCode } from "../data.js";
import type { SettingsContext, SettingsSection } from "./types.js";

const OFF_NOTE = "Off. Only this computer can open the dashboard.";
const WARNING =
  "Anyone with the code or the QR code can see and change your plans from this network. Turn this on only at home or on another network you trust, not on public Wi-Fi.";

function Network({ ctx }: { ctx: SettingsContext }) {
  const enabled = (ctx.computer?.settings as { network?: { enabled: boolean } } | undefined)?.network?.enabled;
  const [view, setView] = useState<NetworkView>();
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
              <ul>{view.addresses.map((a) => <li key={a}><code>{a}</code></li>)}</ul>
            </div>
          )}
          {here && view.code && (
            <div className="network-pair">
              {view.qr && (
                <figure className="network-qr">
                  {/* the picture is made by the dashboard's own server (network.ts qrSvg), never from what someone typed */}
                  <div className="network-qr-image" aria-label="QR code that opens the dashboard and signs the device in" role="img"
                    dangerouslySetInnerHTML={{ __html: view.qr }} />
                  <figcaption>Scan it with the phone's or tablet's camera: it opens the dashboard and signs the device in.</figcaption>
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
    </div>
  );
}

export const networkSection: SettingsSection = {
  id: "network",
  group: "network",
  title: "Phone, tablet and other computers",
  Component: Network,
  reset: (ctx) => (ctx.computer === null ? undefined : ctx.resetComputer("network")),
};
