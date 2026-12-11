// Built to /boot.js by vite.config.ts and loaded by index.html before the first
// paint: it brings the stored preferences up to the current scheme, then marks
// <html> with them, so the window opens in its theme, corners and language
// instead of flashing the defaults until the app loads. The app's store
// (src/lib/preferences.ts) keeps <html> in step from there.
import { applyPreferencesToDocument, interfaceLanguage, isDarkTheme, migratePreferences, readPreference } from "./shared/preferences";

try {
  migratePreferences(localStorage);
  const computerIsDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  applyPreferencesToDocument(document.documentElement, {
    dark: isDarkTheme(readPreference(localStorage, "theme"), computerIsDark),
    sharp: readPreference(localStorage, "corners") === "sharp",
    language: interfaceLanguage(readPreference(localStorage, "language"), navigator.languages),
    discreet: readPreference(localStorage, "discreet"),
  });
} catch {
  // Storage refused: the app applies the defaults when it loads.
}
