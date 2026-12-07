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

// After a deploy the old hashed chunk files are gone; a stale tab loading a
// not-yet-visited lazy route would hit a 404. Vite signals exactly this via
// `vite:preloadError` — reload once to pick up the new bundle.
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  const KEY = "kleaf-chunk-reload";
  if (sessionStorage.getItem(KEY)) return; // avoid a reload loop
  sessionStorage.setItem(KEY, "1");
  window.location.reload();
});
window.addEventListener("load", () => sessionStorage.removeItem("kleaf-chunk-reload"));

createRoot(document.getElementById("root")!).render(<App />);
