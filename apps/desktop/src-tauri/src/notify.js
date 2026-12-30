// Runs in the dashboard's page. The dashboard shows its pop-ups with the browser's Notification;
// here they become the computer's own notifications. Nothing changes in the dashboard itself.
(() => {
  if (location.protocol !== "http:" || location.hostname !== "localhost" || !window.__TAURI_INTERNALS__) return;
  const invoke = window.__TAURI_INTERNALS__.invoke;
  class DesktopNotification {
    static permission = "granted";
    static requestPermission() {
      return Promise.resolve("granted");
    }
    constructor(title, options = {}) {
      invoke("plugin:notification|notify", { options: { title: String(title), body: options.body ? String(options.body) : undefined } }).catch(() => {});
      this.onclick = null;
    }
    close() {}
    addEventListener() {}
    removeEventListener() {}
  }
  window.Notification = DesktopNotification;
})();
