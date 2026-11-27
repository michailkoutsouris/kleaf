// The bank details a payable document prints, as text: the business's account
// and an RF creditor reference (ISO 11649) derived from the immutable document
// number, so a bank transfer reconciles to its document. No document prints a
// QR code (spec story 74).
import type { InvoiceRecord } from "@/lib/invoices-storage";

export type PaymentSettings = {
  iban?: string | null;
  beneficiary?: string | null;
  bic?: string | null;
};

/** mod-97 over a digit-expanded alphanumeric string (letters → 10..35). */
function mod97(input: string): number {
  let remainder = 0;
  for (const char of input) {
    const value = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder;
}

/**
 * ISO 11649 RF creditor reference from a free-form reference (we use the
 * document number, e.g. "TIM-00042" → "TIM00042"). Deterministic and stable
 * because legal document numbers never change.
 */
export function computeRfReference(raw: string): string {
  const reference = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 21);
  if (!reference) return "";
  // Check digits chosen so that mod97(reference + "RF" + check) === 1.
  const check = 98 - mod97(`${reference}RF00`);
  return `RF${String(check).padStart(2, "0")}${reference}`;
}

/** True when the RF reference round-trips the ISO 11649 validation. */
export function isValidRfReference(rf: string): boolean {
  if (!/^RF\d{2}[A-Z0-9]{1,21}$/.test(rf)) return false;
  return mod97(rf.slice(4) + rf.slice(0, 4)) === 1;
}

/** Kinds with nothing to pay. */
const NON_PAYABLE_KINDS = new Set(["credit_note", "delivery_note"]);

export interface DocumentPayment {
  iban: string;
  beneficiary: string;
  bic: string | null;
  /** The RF creditor reference to quote with the transfer. */
  rf: string;
}

/** What a document prints for paying it by transfer: the account and its reference, when it is payable and an account is set. */
export function documentPayment(
  invoice: InvoiceRecord,
  payment: PaymentSettings | null | undefined,
): DocumentPayment | null {
  const amount = Number(invoice.totals?.payableAmount ?? 0);
  if (
    !payment?.iban ||
    !payment.beneficiary ||
    amount <= 0 ||
    NON_PAYABLE_KINDS.has(invoice.documentKind) ||
    invoice.cancelledAt != null
  ) {
    return null;
  }
  return {
    iban: payment.iban,
    beneficiary: payment.beneficiary,
    bic: payment.bic || null,
    rf: computeRfReference(invoice.documentNumber ?? invoice.publicId),
  };
}

/** The payment details' labels in the document's language. */
export const paymentLabels = (language: string) =>
  language === "en"
    ? { beneficiary: "Beneficiary", reference: "Payment reference" }
    : { beneficiary: "Δικαιούχος", reference: "Κωδικός πληρωμής" };
