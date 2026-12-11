import type { TranslationTable } from "../../shared/i18n-core";

import { de } from "./de";
import { el } from "./el";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { it } from "./it";

// The window's text, one file per language, keyed by the English source text.
export const translationTable: TranslationTable = { el, en, de, fr, es, it };
