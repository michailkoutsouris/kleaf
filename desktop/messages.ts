// The main process's dialogs, menu, notifications and replies, in the
// interface language the window reports (kleafDesktop.setLanguage), through
// the same core and keys as the window. The bundle carries only the keys the
// main process (and the replies of the service it starts) can show:
// desktop/build.mjs cuts the table down.
import { translationTable } from "../src/lib/translations";
import { translate, type Language, type TranslationParams } from "../src/shared/i18n-core";

export { pickLanguage } from "../src/shared/i18n-core";

/** `key`'s text in `language` with its `{{name}}` slots filled; the English key itself where there is none. */
export const message = (language: Language, key: string, params?: TranslationParams): string =>
  translate(translationTable, language, key, params);
