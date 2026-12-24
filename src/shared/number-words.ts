// A whole number in words, in each document language, for a document's
// "total in words" line (amountInWords in document-wording.ts). Up to
// 999 999 in words; anything larger prints as digits.
import type { Language } from "./i18n-core";

const LIMIT = 1_000_000;

const EN_SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function english(value: number): string {
  if (value < 20) return EN_SMALL[value];
  if (value < 100) return [EN_TENS[Math.floor(value / 10)], value % 10 ? EN_SMALL[value % 10] : ""].filter(Boolean).join(" ");
  if (value < 1000) return [`${EN_SMALL[Math.floor(value / 100)]} hundred`, value % 100 ? english(value % 100) : ""].filter(Boolean).join(" ");
  return [`${english(Math.floor(value / 1000))} thousand`, value % 1000 ? english(value % 1000) : ""].filter(Boolean).join(" ");
}

// Greek counts money (neuter nouns) in neuter forms but thousands (χιλιάδες) in feminine ones:
// 3 000 is "τρεις χιλιάδες", 200 000 "διακόσιες χιλιάδες".
const EL_SMALL = ["μηδέν", "ένα", "δύο", "τρία", "τέσσερα", "πέντε", "έξι", "επτά", "οκτώ", "εννέα", "δέκα", "έντεκα", "δώδεκα", "δεκατρία", "δεκατέσσερα", "δεκαπέντε", "δεκαέξι", "δεκαεπτά", "δεκαοκτώ", "δεκαεννέα"];
const EL_SMALL_FEMININE: Record<number, string> = { 1: "μία", 3: "τρεις", 4: "τέσσερις", 13: "δεκατρείς", 14: "δεκατέσσερις" };
const EL_TENS = ["", "", "είκοσι", "τριάντα", "σαράντα", "πενήντα", "εξήντα", "εβδομήντα", "ογδόντα", "ενενήντα"];
const EL_HUNDREDS = ["", "εκατό", "διακόσια", "τριακόσια", "τετρακόσια", "πεντακόσια", "εξακόσια", "επτακόσια", "οκτακόσια", "εννιακόσια"];

function greek(value: number, feminine = false): string {
  if (value < 20) return (feminine && EL_SMALL_FEMININE[value]) || EL_SMALL[value];
  if (value < 100) return [EL_TENS[Math.floor(value / 10)], value % 10 ? greek(value % 10, feminine) : ""].filter(Boolean).join(" ");
  if (value < 1000) {
    const hundreds = Math.floor(value / 100);
    const rest = value % 100;
    // 100 alone is "εκατό", followed by more "εκατόν"; 200-900 take the feminine -ες.
    const head = hundreds === 1 ? (rest ? "εκατόν" : "εκατό") : feminine ? EL_HUNDREDS[hundreds].replace(/α$/, "ες") : EL_HUNDREDS[hundreds];
    return [head, rest ? greek(rest, feminine) : ""].filter(Boolean).join(" ");
  }
  const thousands = Math.floor(value / 1000);
  const head = thousands === 1 ? "χίλια" : `${greek(thousands, true)} χιλιάδες`;
  return [head, value % 1000 ? greek(value % 1000) : ""].filter(Boolean).join(" ");
}

// German writes a number below a million as one word; "eins" ends a number, "ein" starts a compound.
const DE_SMALL = ["null", "eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf", "dreizehn", "vierzehn", "fünfzehn", "sechzehn", "siebzehn", "achtzehn", "neunzehn"];
const DE_TENS = ["", "", "zwanzig", "dreißig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig", "neunzig"];
const deHead = (value: number) => (value === 1 ? "ein" : german(value));

function german(value: number): string {
  if (value < 20) return DE_SMALL[value];
  if (value < 100) return `${value % 10 ? `${deHead(value % 10)}und` : ""}${DE_TENS[Math.floor(value / 10)]}`;
  if (value < 1000) return `${deHead(Math.floor(value / 100))}hundert${value % 100 ? german(value % 100) : ""}`;
  return `${deHead(Math.floor(value / 1000))}tausend${value % 1000 ? german(value % 1000) : ""}`;
}

const FR_SMALL = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
const FR_TENS = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante", "quatre-vingt", "quatre-vingt"];

// `final`: nothing follows but the noun, so 80 and 200 keep their plural s ("quatre-vingts", "deux cents").
function french(value: number, final = true): string {
  if (value < 20) return FR_SMALL[value];
  if (value < 100) {
    const tens = Math.floor(value / 10);
    // 70-79 and 90-99 count on from 60 and 80: soixante-douze, quatre-vingt-dix-neuf.
    const unit = tens === 7 || tens === 9 ? (value % 10) + 10 : value % 10;
    if (unit === 0) return tens === 8 && final ? "quatre-vingts" : FR_TENS[tens];
    const joiner = (unit === 1 || unit === 11) && tens < 8 ? " et " : "-";
    return `${FR_TENS[tens]}${joiner}${FR_SMALL[unit]}`;
  }
  if (value < 1000) {
    const hundreds = Math.floor(value / 100);
    const rest = value % 100;
    const head = hundreds === 1 ? "cent" : `${FR_SMALL[hundreds]} cent${rest || !final ? "" : "s"}`;
    return rest ? `${head} ${french(rest, final)}` : head;
  }
  const thousands = Math.floor(value / 1000);
  const head = thousands === 1 ? "mille" : `${french(thousands, false)} mille`;
  return value % 1000 ? `${head} ${french(value % 1000, final)}` : head;
}

// Spanish shortens a count before its noun: "un", "veintiún", "veintiún mil".
const ES_SMALL = ["cero", "un", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiún", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve"];
const ES_TENS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const ES_HUNDREDS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];

function spanish(value: number): string {
  if (value < 30) return ES_SMALL[value];
  if (value < 100) return value % 10 ? `${ES_TENS[Math.floor(value / 10)]} y ${ES_SMALL[value % 10]}` : ES_TENS[Math.floor(value / 10)];
  if (value < 1000) {
    if (value === 100) return "cien";
    return value % 100 ? `${ES_HUNDREDS[Math.floor(value / 100)]} ${spanish(value % 100)}` : ES_HUNDREDS[Math.floor(value / 100)];
  }
  const thousands = Math.floor(value / 1000);
  const head = thousands === 1 ? "mil" : `${spanish(thousands)} mil`;
  return value % 1000 ? `${head} ${spanish(value % 1000)}` : head;
}

// Italian writes a number as one word; a tens word drops its last vowel before
// "uno" and "otto" (ventuno, ventotto) and a final "tre" takes its accent (ventitré).
const IT_SMALL = ["zero", "uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove", "dieci", "undici", "dodici", "tredici", "quattordici", "quindici", "sedici", "diciassette", "diciotto", "diciannove"];
const IT_TENS = ["", "", "venti", "trenta", "quaranta", "cinquanta", "sessanta", "settanta", "ottanta", "novanta"];

function italianBelowThousand(value: number): string {
  if (value < 20) return IT_SMALL[value];
  if (value < 100) {
    const tens = IT_TENS[Math.floor(value / 10)];
    const unit = value % 10;
    if (!unit) return tens;
    return `${unit === 1 || unit === 8 ? tens.slice(0, -1) : tens}${unit === 3 ? "tré" : IT_SMALL[unit]}`;
  }
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  const head = hundreds === 1 ? "cento" : `${IT_SMALL[hundreds]}cento`;
  if (!rest) return head;
  const tail = rest === 3 ? "tré" : italianBelowThousand(rest);
  // centotto, centottanta: "cento" drops its o before an o.
  return tail.startsWith("ott") ? `${head.slice(0, -1)}${tail}` : `${head}${tail}`;
}

function italian(value: number): string {
  if (value < 1000) return italianBelowThousand(value);
  const thousands = Math.floor(value / 1000);
  const rest = value % 1000;
  const head = thousands === 1 ? "mille" : `${italianBelowThousand(thousands).replace(/é$/, "e")}mila`;
  return rest ? `${head}${rest === 3 ? "tré" : italianBelowThousand(rest)}` : head;
}

const WORDS: Record<Language, (value: number) => string> = {
  en: english,
  el: (value) => greek(value),
  de: german,
  fr: (value) => french(value),
  es: spanish,
  it: italian,
};

/** A whole number of 0 or more in words in `language`; digits from a million up. */
export function numberWords(value: number, language: Language): string {
  const whole = Math.max(0, Math.floor(value));
  return whole < LIMIT ? WORDS[language](whole) : String(whole);
}
