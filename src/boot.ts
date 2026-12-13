// Built to /boot.js by vite.config.ts and loaded by index.html before the first
// paint: it marks <html> with the stored preferences, so the window opens in its
// theme, corners and language instead of flashing the defaults until the app loads. The app's store
// (src/lib/preferences.ts) keeps <html> in step from there.
import { computerLanguages } from "./shared/desktop-contract";
import { applyPreferencesToDocument, documentMarks, readPreference } from "./shared/preferences";

try {
  const dark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  applyPreferencesToDocument(
    document.documentElement,
    documentMarks((name) => readPreference(localStorage, name), { dark, languages: computerLanguages() }),
  );
} catch {
  // Storage refused: the app applies the defaults when it loads.
}
