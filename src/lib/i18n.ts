import { useSyncExternalStore } from "react";

import { el } from "./translations/el";
import { en } from "./translations/en";

// One file per language under ./translations, keyed by the English source text.
const translationTable = { el, en };

export type Language = keyof typeof translationTable;

const isLanguage = (value: string | null): value is Language =>
  value !== null &&
  Object.prototype.hasOwnProperty.call(translationTable, value);

// Store current language in sessionStorage (per-tab during active session)
// Falls back to localStorage for "remember me" functionality
const applyLanguageToDocument = (lang: Language): void => {
  if (typeof document === "undefined") {
    return;
  }

  document.documentElement.lang = lang;
  document.documentElement.setAttribute("data-language", lang);
};

let currentLanguage: Language = (() => {
  if (typeof window !== "undefined") {
    // First check sessionStorage (active session, per-tab)
    const sessionStored = sessionStorage.getItem("language");
    if (isLanguage(sessionStored)) {
      applyLanguageToDocument(sessionStored);
      return sessionStored;
    }
    // Then check localStorage (remember-me across sessions)
    const stored = localStorage.getItem("language");
    const resolved = isLanguage(stored) ? stored : "el";
    applyLanguageToDocument(resolved);
    return resolved;
  }
  return "el";
})();

export const getLanguage = (): Language => currentLanguage;

export const setLanguage = (lang: Language): void => {
  if (lang === currentLanguage) return;
  currentLanguage = lang;
  applyLanguageToDocument(lang);
  if (typeof window !== "undefined") {
    // Store in sessionStorage (per-tab)
    sessionStorage.setItem("language", lang);
    // Also store in localStorage for remember-me
    localStorage.setItem("language", lang);
    // Dispatch custom event to notify about language change
    window.dispatchEvent(new Event("languageChanged"));
  }
};

/**
 * Subscribe to language changes (the `languageChanged` window event). Returns an
 * unsubscribe fn — the contract `useSyncExternalStore` expects.
 */
export const subscribeLanguage = (onChange: () => void): (() => void) => {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("languageChanged", onChange);
  return () => window.removeEventListener("languageChanged", onChange);
};

/**
 * Reactive language hook. Components that render translated text via `t()` but
 * are `memo`'d (e.g. the sidebar nav items) won't re-render on a language switch
 * because their props don't change — calling `useLanguage()` subscribes them to
 * language changes so they re-render immediately, no page refresh needed.
 */
export const useLanguage = (): Language =>
  useSyncExternalStore(subscribeLanguage, getLanguage, () => "el" as Language);

export const t = (key: string): string => {
  return translationTable[currentLanguage]?.[key] || key;
};
