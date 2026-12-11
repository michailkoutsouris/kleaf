// The translation core the window (src/lib/i18n.ts), the local service and the
// desktop main process (desktop/messages.ts) share. Each brings its own table;
// this file holds no translated text, so the main process never bundles the window's.

/** Every shipped language, in picker order. */
export const LANGUAGE_CODES = ["el", "en", "de", "fr", "es", "it"] as const;
export type Language = (typeof LANGUAGE_CODES)[number];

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

/** English is the source text, so it is the language of last resort. */
export const FALLBACK_LANGUAGE: Language = "en";

export const isLanguage = (value: unknown): value is Language =>
  typeof value === "string" && (LANGUAGE_CODES as readonly string[]).includes(value);

/**
 * The first shipped language among `candidates` (a saved choice, then the
 * computer's language tags such as "de-AT"), else English.
 */
export const pickLanguage = (candidates: readonly (string | null | undefined)[]): Language =>
  candidates.map((tag) => tag?.split("-")[0].toLowerCase()).find(isLanguage) ?? FALLBACK_LANGUAGE;

export type TranslationParams = Record<string, string | number>;
export type TranslationTable = Record<Language, Record<string, string>>;

/** The shape of `t`, for code the window and the main process both run with their own. */
export type Translate = (key: string, params?: TranslationParams) => string;

/** Fills each `{{name}}` slot from `params`; a slot with no value stays as written. */
export const interpolate = (text: string, params?: TranslationParams): string =>
  params ? text.replace(/\{\{(\w+)\}\}/g, (slot, name: string) => (name in params ? String(params[name]) : slot)) : text;

/** `key`'s text in `language` with its slots filled; the English key itself where there is none. */
export const translate = (
  table: Partial<TranslationTable>,
  language: Language,
  key: string,
  params?: TranslationParams,
): string => interpolate(table[language]?.[key] || key, params);
