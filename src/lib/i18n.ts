import { useSyncExternalStore } from "react";

import { translate, type Language, type TranslationParams } from "../shared/i18n-core";
import { currentLanguage, setPreference, subscribePreference } from "./preferences";

import { translationTable } from "./translations";

export { isLanguage, LANGUAGE_CODES, LANGUAGES, type Language, type TranslationParams } from "../shared/i18n-core";

// The chosen language is a preference of this computer (src/lib/preferences.ts,
// which also marks <html lang>). Nothing is stored until the user chooses, so
// until then the app follows the computer's language.
export const getLanguage = currentLanguage;

export const setLanguage = (language: Language): void => {
  if (language !== currentLanguage()) setPreference("language", language);
};

/** Calls `onChange` after each language switch; returns the unsubscribe function. */
export const subscribeLanguage = (onChange: () => void): (() => void) => subscribePreference("language", onChange);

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
export const t = (key: string, params?: TranslationParams, language: Language = currentLanguage()): string =>
  translate(translationTable, language, key, params);

/**
 * A label and its value ("Stock: 4") worded the language's way (French puts a
 * space before the colon). The one way to show a label beside a value in
 * running text: never glue a colon in code. `LabelValue` (ui/label-value.tsx)
 * is the same for a value or label that is an element.
 */
export const labelValue = (label: string, value: string | number, language?: Language): string =>
  t("{{label}}: {{value}}", { label, value }, language);
