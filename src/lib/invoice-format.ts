import { formatDate, formatNumber, NUMERIC_DATE } from "@/lib/formats";
import type { InvoiceLanguage, InvoiceRecord } from "@/lib/invoices-storage";

// A business document formats in its own language, whatever the computer's locale.

export function formatInvoiceMoney(
  value: number | undefined,
  currency: string | undefined,
  language: InvoiceLanguage = "el",
) {
  const amount = Number(value ?? 0);
  try {
    return formatNumber(
      amount,
      { style: "currency", currency: currency || "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 },
      language,
    );
  } catch {
    return `${amount.toFixed(2)} ${currency || "EUR"}`;
  }
}

export function formatInvoiceDate(
  value: string | undefined,
  language: InvoiceLanguage = "el",
) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return formatDate(date, NUMERIC_DATE, language);
}

export function getInvoiceFileName(invoice: InvoiceRecord) {
  const title = invoice.labels.title
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase();
  return `${invoice.publicId}-${title || "invoice"}.pdf`;
}

export function getInvoicePaymentLabel(invoice: InvoiceRecord) {
  return invoice.paymentMethod
    ? invoice.labels.paymentMethods[invoice.paymentMethod]
    : "—";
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

function currencyWord(currency: string, language: InvoiceLanguage, amount: number) {
  const normalized = currency.toUpperCase();
  if (language === "el") {
    if (normalized === "EUR") return "ευρώ";
    if (normalized === "USD") return "δολάρια";
    return normalized;
  }
  if (normalized === "EUR") return amount === 1 ? "euro" : "euros";
  if (normalized === "USD") return amount === 1 ? "dollar" : "dollars";
  return normalized;
}

export function formatInvoiceTotalInWords(invoice: InvoiceRecord) {
  const language = invoice.language;
  const currency = invoice.totals.currency || invoice.currency || "EUR";
  const amount = Math.max(0, Number(invoice.totals.payableAmount ?? 0));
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

export function getInvoiceSerialNumber(invoice: InvoiceRecord) {
  const numericSuffix = invoice.publicId.match(/(\d+)$/)?.[1];
  return numericSuffix || invoice.publicId;
}

export function getInvoiceTotalInWordsLabel(language: InvoiceLanguage) {
  return language === "en" ? "Invoice Total (in words)" : "Σύνολο παραστατικού (ολογράφως)";
}
