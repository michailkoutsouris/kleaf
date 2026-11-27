// The main process's dialogs, notification and replies in the interface
// language the window reports (korvinDesktop.setLanguage), from the window's
// own translation files. Menu labels stay English for now.
import { translationTable } from "../src/lib/translations";

type Language = keyof typeof translationTable;

const isShipped = (language: string): language is Language => Object.hasOwn(translationTable, language);

/** The first shipped language among `candidates` (language tags such as "de-AT"), else English. */
export function pickLanguage(candidates: (string | null | undefined)[]): Language {
  for (const tag of candidates) {
    const language = tag?.split("-")[0].toLowerCase();
    if (language && isShipped(language)) return language;
  }
  return "en";
}

/** `key`'s text in `language`; the English key itself where there is none. */
export const translate = (language: string, key: string): string =>
  (isShipped(language) ? (translationTable[language] as Record<string, string>)[key] : undefined) || key;
