import { de } from "./de";
import { el } from "./el";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { it } from "./it";

// One file per language, keyed by the English source text. The window (i18n.ts)
// and the desktop shell's main process (desktop/messages.ts) both read this table.
export const translationTable = { el, en, de, fr, es, it };
