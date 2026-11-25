// Payment QR for documents (compliance track P4).
//
// Two artifacts per payable document:
// - an RF creditor reference (ISO 11649) derived deterministically from the
//   immutable legal document number, so bank transfers reconcile to documents;
// - an EPC QR payload (European Payments Council "SCT" quick-response format,
//   version 002) that Greek banking apps (IRIS/SEPA credit transfer) scan to
//   pre-fill beneficiary, IBAN, amount and the RF reference.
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

// EPC069-12 defines the SCT QR for credit transfers in this one currency, so the QR
// is offered only for documents in that currency.
const EPC_CURRENCY = "EUR";

export interface EpcQrInput {
  beneficiary: string;
  iban: string;
  bic?: string | null;
  /** Amount in the EPC currency, > 0. */
  amount: number;
  /** RF creditor reference (preferred) — mutually exclusive with freeText. */
  reference?: string;
  freeText?: string;
}

/**
 * EPC QR (SCT) payload, version 002, UTF-8. Understood by EU/Greek banking
 * apps for SEPA/IRIS credit transfers.
 */
export function buildEpcQrPayload(input: EpcQrInput): string {
  const amount = Math.round(input.amount * 100) / 100;
  const lines = [
    "BCD",
    "002",
    "1",
    "SCT",
    (input.bic ?? "").toUpperCase(),
    input.beneficiary.slice(0, 70),
    input.iban.replace(/ /g, "").toUpperCase(),
    `${EPC_CURRENCY}${amount.toFixed(2)}`,
    "", // purpose code
    input.reference ?? "",
    input.reference ? "" : (input.freeText ?? "").slice(0, 140),
  ];
  // Trailing empty lines may be omitted per the spec.
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

/** Kinds that never carry a payment QR (nothing payable). */
const NON_PAYABLE_KINDS = new Set(["credit_note", "delivery_note"]);

export interface DocumentQrs {
  /** EPC payload + RF reference when the document is payable and the org
   *  configured its IBAN. */
  payment?: { payload: string; rf: string };
  /** ΑΑΔΕ verification URL when the document has been transmitted. */
  mydataUrl?: string;
}

/** The QR set for one document, derived from the invoice + org settings. */
export function buildDocumentQrs(
  invoice: InvoiceRecord,
  payment: PaymentSettings | null | undefined,
): DocumentQrs {
  const result: DocumentQrs = {};
  if (invoice.mydataQrUrl && invoice.mydataStatus === "submitted") {
    result.mydataUrl = invoice.mydataQrUrl;
  }
  const amount = Number(invoice.totals?.payableAmount ?? 0);
  if (
    payment?.iban &&
    payment.beneficiary &&
    amount > 0 &&
    invoice.currency === EPC_CURRENCY &&
    !NON_PAYABLE_KINDS.has(invoice.documentKind) &&
    invoice.cancelledAt == null
  ) {
    const rf = computeRfReference(invoice.documentNumber ?? invoice.publicId);
    result.payment = {
      rf,
      payload: buildEpcQrPayload({
        beneficiary: payment.beneficiary,
        iban: payment.iban,
        bic: payment.bic,
        amount,
        reference: rf,
      }),
    };
  }
  return result;
}
