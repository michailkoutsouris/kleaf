import { useSyncExternalStore } from "react";

import {
  isLanguage,
  pickLanguage,
  translate,
  type Language,
  type TranslationParams,
} from "../shared/i18n-core";

import { translationTable } from "./translations";

export { isLanguage, LANGUAGE_CODES, type Language, type TranslationParams } from "../shared/i18n-core";

/**
 * Every shipped language by its own name, with its native-speaker review. The
 * picker marks a language beta while its review is `pending`; once a native
 * speaker's corrections are merged, replace that with `reviewed` naming the
 * reviewer and the date.
 */
export const LANGUAGES: Record<Language, { name: string; review: { reviewed: string } | { pending: string } }> = {
  el: { name: "Ελληνικά", review: { reviewed: "Greek is the app's original language." } },
  en: { name: "English", review: { reviewed: "English is the source text." } },
  de: { name: "Deutsch", review: { pending: "Drafted with AI; no native-speaker review yet." } },
  fr: { name: "Français", review: { pending: "Drafted with AI; no native-speaker review yet." } },
  es: { name: "Español", review: { pending: "Drafted with AI; no native-speaker review yet." } },
  it: { name: "Italiano", review: { pending: "Drafted with AI; no native-speaker review yet." } },
};

// The one place the chosen language is kept. Nothing is stored until the user
// chooses, so until then the app follows the computer's language.
const STORAGE_KEY = "language";
const CHANGE_EVENT = "languageChanged";

const applyToDocument = (language: Language): void => {
  document.documentElement.lang = language;
  document.documentElement.setAttribute("data-language", language);
};

let currentLanguage: Language = pickLanguage([localStorage.getItem(STORAGE_KEY), ...navigator.languages]);
applyToDocument(currentLanguage);

export const getLanguage = (): Language => currentLanguage;

export const setLanguage = (language: Language): void => {
  if (language === currentLanguage) return;
  currentLanguage = language;
  applyToDocument(language);
  localStorage.setItem(STORAGE_KEY, language);
  window.dispatchEvent(new Event(CHANGE_EVENT));
};

/** Calls `onChange` after each language switch; returns the unsubscribe function. */
export const subscribeLanguage = (onChange: () => void): (() => void) => {
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CHANGE_EVENT, onChange);
};

/**
 * The interface language, re-rendering the caller when it switches. App
 * re-renders the tree on a switch; a memoised component or a `useMemo` that
 * holds translated text takes this value too (as a dependency), or it keeps
 * the old language's words.
 */
export const useLanguage = (): Language => useSyncExternalStore(subscribeLanguage, getLanguage);

/**
 * `key` (the English source text) in `language`, the interface language by
 * default, with each `{{name}}` slot filled from `params`. A key with no
 * entry shows as written.
 */
export const t = (key: string, params?: TranslationParams, language: Language = currentLanguage): string =>
  translate(translationTable, language, key, params);
