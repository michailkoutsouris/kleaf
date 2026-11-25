import { useSyncExternalStore } from "react";

import { de } from "./translations/de";
import { el } from "./translations/el";
import { en } from "./translations/en";
import { es } from "./translations/es";
import { fr } from "./translations/fr";
import { it } from "./translations/it";

// One file per language under ./translations, keyed by the English source text.
const translationTable = { el, en, de, fr, es, it };

export type Language = keyof typeof translationTable;

/**
 * Every shipped language in picker order, by its own name, with its
 * native-speaker review. The picker marks a language beta while its review is
 * `pending`; once a native speaker's corrections are merged, replace that with
 * `reviewed` naming the reviewer and the date.
 */
export const LANGUAGES: Record<
  Language,
  { name: string; review: { reviewed: string } | { pending: string } }
> = {
  el: { name: "Ελληνικά", review: { reviewed: "Greek is the app's original language." } },
  en: { name: "English", review: { reviewed: "English is the source text." } },
  de: { name: "Deutsch", review: { pending: "Drafted with AI; no native-speaker review yet." } },
  fr: { name: "Français", review: { pending: "Drafted with AI; no native-speaker review yet." } },
  es: { name: "Español", review: { pending: "Drafted with AI; no native-speaker review yet." } },
  it: { name: "Italiano", review: { pending: "Drafted with AI; no native-speaker review yet." } },
};

export const isLanguage = (value: string | null | undefined): value is Language =>
  value != null && Object.prototype.hasOwnProperty.call(translationTable, value);

// Store current language in sessionStorage (per-tab during active session)
// Falls back to localStorage for "remember me" functionality
const applyLanguageToDocument = (lang: Language): void => {
  if (typeof document === "undefined") {
    return;
  }

  document.documentElement.lang = lang;
  document.documentElement.setAttribute("data-language", lang);
};

// The first of the computer's preferred languages that ships, e.g. "de" for de-AT.
const computerLanguage = (): Language | undefined =>
  navigator.languages.map((tag) => tag.split("-")[0].toLowerCase()).find(isLanguage);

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
    // A computer language that doesn't ship falls back to English, the source text.
    const resolved = isLanguage(stored) ? stored : (computerLanguage() ?? "en");
    applyLanguageToDocument(resolved);
    return resolved;
  }
  return "en";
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
  useSyncExternalStore(subscribeLanguage, getLanguage, () => "en" as Language);

export const t = (key: string): string => {
  return translationTable[currentLanguage]?.[key] || key;
};

/**
 * Per language other than English, the English keys it has no entry for
 * (untranslated) and the keys English doesn't have (extra).
 */
export const translationKeyParity = (
  tables: Record<string, Record<string, string>> = translationTable,
): Record<string, { missing: string[]; extra: string[] }> => {
  const english = new Set(Object.keys(tables.en));
  return Object.fromEntries(
    Object.entries(tables)
      .filter(([lang]) => lang !== "en")
      .map(([lang, table]) => {
        const keys = new Set(Object.keys(table));
        return [
          lang,
          {
            missing: [...english].filter((key) => !keys.has(key)),
            extra: [...keys].filter((key) => !english.has(key)),
          },
        ];
      }),
  );
};

// The {{name}} and {name} slots that callers fill in after t().
const placeholdersOf = (text: string): string =>
  (text.match(/\{\{\w+\}\}|\{\w+\}/g) ?? []).sort().join(" ");

/**
 * Per language other than English, the keys whose text does not carry exactly
 * the placeholders of the English text. Missing keys are left to the parity check.
 */
export const translationPlaceholderMismatches = (
  tables: Record<string, Record<string, string>> = translationTable,
): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(tables)
      .filter(([lang]) => lang !== "en")
      .map(([lang, table]) => [
        lang,
        Object.keys(tables.en).filter(
          (key) =>
            table[key] !== undefined &&
            placeholdersOf(table[key]) !== placeholdersOf(tables.en[key]),
        ),
      ]),
  );
