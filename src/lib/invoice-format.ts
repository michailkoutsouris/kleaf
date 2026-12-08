import { formatDate, formatMoney, formatNumber, numberFormat, NUMERIC_DATE } from "@/lib/formats";
import type { InvoiceDocumentKind, InvoiceLanguage } from "@/lib/invoices-storage";
import { LANGUAGES } from "@/lib/i18n";
import type { BusinessDocumentKind } from "@/shared/business-documents";
import { DOCUMENT_LANGUAGES } from "@/shared/document-wording";
import { defineVocabulary } from "@/lib/vocabulary";
import type { EnumEntry } from "@/shared/vocabulary";
import { DELIVERY_PURPOSES, DELIVERY_STATUSES } from "@/shared/vocabularies";

/** The languages a document can be issued in, each by its own name, for a language picker. */
export const DOCUMENT_LANGUAGE_OPTIONS = DOCUMENT_LANGUAGES.map((value) => ({ value, label: LANGUAGES[value].name }));

const INVOICE_KIND_ENTRIES = {
  invoice: { label: "Invoice" },
  receipt: { label: "Receipt" },
  credit_note: { label: "Credit note" },
  delivery_note: { label: "Delivery note" },
} satisfies Record<InvoiceDocumentKind, EnumEntry>;

/** The kinds of document the invoicing page lists, by their names in the interface. */
export const INVOICE_DOCUMENT_KIND = defineVocabulary<InvoiceDocumentKind>(INVOICE_KIND_ENTRIES);

/** Every kind of business document with a numbered series: the invoicing ones and the quote. */
export const DOCUMENT_KIND = defineVocabulary<BusinessDocumentKind>({
  ...INVOICE_KIND_ENTRIES,
  quote: { label: "Quote / pro-forma" },
});

/** Why goods move under a delivery note. */
export const DELIVERY_PURPOSE = defineVocabulary(DELIVERY_PURPOSES.entries);

/** Where a delivery note's goods are on their way to the customer. */
export const DELIVERY_STATUS = defineVocabulary(DELIVERY_STATUSES.entries);

// A business document formats in its own language, whatever the computer's locale.

/** An amount in the document's own currency (the business currency it was issued in). */
export function formatInvoiceMoney(
  value: number | undefined,
  currency: string | undefined,
  language: InvoiceLanguage,
) {
  return formatMoney(value, currency, { minimumFractionDigits: 2, maximumFractionDigits: 2, locale: language });
}

/** A tax rate (24 for 24%) in the document's language. */
export function formatInvoicePercent(rate: number, language: InvoiceLanguage) {
  return formatNumber(rate / 100, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }, language);
}

export function formatInvoiceDate(
  value: string | undefined,
  language: InvoiceLanguage,
) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return formatDate(date, NUMERIC_DATE, language);
}

const EN_UNDER_TWENTY = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
] as const;

const EN_TENS = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
] as const;

const EL_UNDER_TWENTY = [
  "μηδέν",
  "ένα",
  "δύο",
  "τρία",
  "τέσσερα",
  "πέντε",
  "έξι",
  "επτά",
  "οκτώ",
  "εννέα",
  "δέκα",
  "έντεκα",
  "δώδεκα",
  "δεκατρία",
  "δεκατέσσερα",
  "δεκαπέντε",
  "δεκαέξι",
  "δεκαεπτά",
  "δεκαοκτώ",
  "δεκαεννέα",
] as const;

const EL_TENS = [
  "",
  "",
  "είκοσι",
  "τριάντα",
  "σαράντα",
  "πενήντα",
  "εξήντα",
  "εβδομήντα",
  "ογδόντα",
  "ενενήντα",
] as const;

const EL_HUNDREDS = [
  "",
  "εκατό",
  "διακόσια",
  "τριακόσια",
  "τετρακόσια",
  "πεντακόσια",
  "εξακόσια",
  "επτακόσια",
  "οκτακόσια",
  "εννιακόσια",
] as const;

function englishWords(value: number): string {
  if (value < 20) return EN_UNDER_TWENTY[value];
  if (value < 100) {
    const tens = Math.floor(value / 10);
    const remainder = value % 10;
    return remainder ? `${EN_TENS[tens]} ${EN_UNDER_TWENTY[remainder]}` : EN_TENS[tens];
  }
  if (value < 1000) {
    const hundreds = Math.floor(value / 100);
    const remainder = value % 100;
    return remainder
      ? `${EN_UNDER_TWENTY[hundreds]} hundred ${englishWords(remainder)}`
      : `${EN_UNDER_TWENTY[hundreds]} hundred`;
  }
  if (value < 1_000_000) {
    const thousands = Math.floor(value / 1000);
    const remainder = value % 1000;
    return remainder
      ? `${englishWords(thousands)} thousand ${englishWords(remainder)}`
      : `${englishWords(thousands)} thousand`;
  }
  return formatNumber(value, {}, "en");
}

function greekWords(value: number): string {
  if (value < 20) return EL_UNDER_TWENTY[value];
  if (value < 100) {
    const tens = Math.floor(value / 10);
    const remainder = value % 10;
    return remainder ? `${EL_TENS[tens]} ${EL_UNDER_TWENTY[remainder]}` : EL_TENS[tens];
  }
  if (value < 1000) {
    const hundreds = Math.floor(value / 100);
    const remainder = value % 100;
    return remainder
      ? `${EL_HUNDREDS[hundreds]} ${greekWords(remainder)}`
      : EL_HUNDREDS[hundreds];
  }
  if (value < 1_000_000) {
    const thousands = Math.floor(value / 1000);
    const remainder = value % 1000;
    const thousandText = thousands === 1 ? "χίλια" : `${greekWords(thousands)} χιλιάδες`;
    return remainder ? `${thousandText} ${greekWords(remainder)}` : thousandText;
  }
  return formatNumber(value, {}, "el");
}

/** The currency's name for this amount in the document's language ("British pounds", "λίρες Αγγλίας"). */
function currencyWord(currency: string, language: InvoiceLanguage, amount: number) {
  // A code Intl doesn't know prints as itself: the words line still names the currency.
  try {
    const parts = numberFormat({ style: "currency", currency, currencyDisplay: "name" }, language).formatToParts(amount);
    return parts.find((part) => part.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}

/**
 * The payable amount in words, for a Greek or English document (a Greek
 * invoice's ολογράφως line); null in a language with no number words here.
 */
export function formatInvoiceTotalInWords(payable: number | undefined, currency: string, language: InvoiceLanguage): string | null {
  if (language !== "el" && language !== "en") return null;
  const amount = Math.max(0, Number(payable ?? 0));
  const whole = Math.floor(amount);
  const cents = Math.round((amount - whole) * 100);
  const words = language === "en" ? englishWords(whole) : greekWords(whole);
  const mainCurrency = currencyWord(currency, language, whole);

  if (cents <= 0) {
    return `${words} ${mainCurrency}`;
  }

  const centsWords = language === "en" ? englishWords(cents) : greekWords(cents);
  const centsLabel = language === "en" ? "cents" : "λεπτά";
  return `${words} ${mainCurrency} ${language === "en" ? "and" : "και"} ${centsWords} ${centsLabel}`;
}
