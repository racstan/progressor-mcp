// Runs in a paired computer's dashboard on the phone (not in the app's own pages): a small button back to
// the list of computers, and a check that the computer still answers. If it stops answering for about
// half a minute, the app's own can't-reach screen takes over and keeps trying by itself.
(() => {
  const home = "__PHONE_HOME__";
  if (!/^https?:$/.test(location.protocol) || location.origin === new URL(home).origin) return;
  const lost = () => {
    location.href = home + "#lost=" + encodeURIComponent(location.origin);
  };
  const add = () => {
    if (document.getElementById("progressor-computers")) return;
    const b = document.createElement("button");
    b.id = "progressor-computers";
    b.type = "button";
    b.textContent = "⇄";
    b.setAttribute("aria-label", "Switch computer");
    b.style.cssText =
      "position:fixed;left:8px;bottom:calc(8px + env(safe-area-inset-bottom));z-index:2147483647;width:40px;height:40px;border-radius:50%;" +
      "border:2px solid rgba(128,128,128,.9);background:rgba(128,128,128,.35);color:inherit;font:20px/1 system-ui,sans-serif;opacity:.6;padding:0";
    b.onclick = () => {
      location.href = home + "#computers";
    };
    (document.body || document.documentElement).appendChild(b);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", add);
  else add();
  let misses = 0;
  setInterval(() => {
    if (document.hidden) return;
    fetch(location.origin + "/", { method: "HEAD", cache: "no-store", credentials: "same-origin" }).then(
      () => (misses = 0),
      () => {
        if (++misses >= 3) lost();
      },
    );
  }, 10000);
})();
