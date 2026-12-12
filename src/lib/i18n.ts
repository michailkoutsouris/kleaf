import { translate, type Language, type TranslationParams } from "../shared/i18n-core";
import { formatNumber } from "./formats";
import { currentLanguage, setPreference, subscribePreference } from "./preferences";

import { translationTable } from "./translations";

export { LANGUAGE_CODES, LANGUAGES, type Language, type TranslationParams } from "../shared/i18n-core";

// The chosen language is a preference of this computer (src/lib/preferences.ts,
// which also marks <html lang>). Nothing is stored until the user chooses, so
// until then the app follows the computer's language.
export const getLanguage = currentLanguage;

export const setLanguage = (language: Language): void => {
  if (language !== currentLanguage()) setPreference("language", language);
};

/** Calls `onChange` after each language switch; returns the unsubscribe function. */
export const subscribeLanguage = (onChange: () => void): (() => void) => subscribePreference("language", onChange);

export { useLanguage } from "./preferences";

/**
 * `key` (the English source text) in `language`, the interface language by
 * default, with each `{{name}}` slot filled from `params`. A key with no
 * entry shows as written. A numeric `count` picks the plural form and is
 * written in the format locale, so a counted text is one call:
 * `t("{{count}} items", { count })`, never a `count === 1` branch.
 */
export const t = (key: string, params?: TranslationParams, language: Language = currentLanguage()): string =>
  translate(translationTable, language, key, params, (count) => formatNumber(count));

/**
 * A label and its value ("Stock: 4") worded the language's way (French puts a
 * space before the colon). The one way to show a label beside a value in
 * running text: never glue a colon in code. `LabelValue` (ui/label-value.tsx)
 * is the same for a value or label that is an element.
 */
export const labelValue = (label: string, value: string | number, language?: Language): string =>
  t("{{label}}: {{value}}", { label, value }, language);
