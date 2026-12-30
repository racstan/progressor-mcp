import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { ErrorBoundary } from "./ErrorBoundary.js";
import { applyMotion, readMotion } from "./motion.js";
import { takeLook } from "./carryLook.js";
import { installWriteToken } from "./writeToken.js";

installWriteToken();
try {
  applyMotion(readMotion(localStorage));
} catch {
  // no storage: full motion
}

const show = () =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ErrorBoundary scope="page">
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
// opened after a change of port: the look comes along first (carryLook.ts)
if (new URL(location.href).searchParams.has("moved")) void takeLook(location, localStorage).catch(show);
else show();
