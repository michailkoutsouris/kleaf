import { createRoot } from "react-dom/client";
import App from "./App.tsx";
// The interface fonts, bundled with the app (no network): Inter (variable, with
// its optical-size axis, so large headings take the display cut) and JetBrains
// Mono, in Latin, Greek and Cyrillic subsets the browser loads by unicode-range.
// Imported here, not from index.css, so tools/third-party-notices.mjs sees the
// packages among the bundle's modules.
import "@fontsource-variable/inter/opsz.css";
import "@fontsource-variable/inter/wght-italic.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "./index.css";
import "./midnight-preview.css";

// After a deploy the old hashed chunk files are gone; a stale tab loading a
// not-yet-visited lazy route would hit a 404. Vite signals exactly this via
// `vite:preloadError` — reload once to pick up the new bundle.
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  const KEY = "korvin-chunk-reload";
  if (sessionStorage.getItem(KEY)) return; // avoid a reload loop
  sessionStorage.setItem(KEY, "1");
  window.location.reload();
});
window.addEventListener("load", () => sessionStorage.removeItem("korvin-chunk-reload"));

// One-time boot cleanup: drop the retired local-first engine's IndexedDB so no
// stale engine data lingers after the migration to TanStack Query.
const RETIRED_ENGINE_DB = "lmkorvin-local-sync";
if (typeof indexedDB !== "undefined") {
  try {
    indexedDB.deleteDatabase(RETIRED_ENGINE_DB);
  } catch {
    // Best-effort — ignore if the legacy DB doesn't exist or can't be removed.
  }
}

createRoot(document.getElementById("root")!).render(<App />);
