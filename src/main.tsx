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
import { applyShellChrome } from "./shared/shell-chrome";

applyShellChrome(document.documentElement);

createRoot(document.getElementById("root")!).render(<App />);
