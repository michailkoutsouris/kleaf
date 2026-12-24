// An invoice, receipt, credit note or delivery note as the document the
// owner hands the customer (see printed-document.ts), and the facts the
// Invoicing page's list, menu and tiles read from the same record. Everything
// is in the document's own language and currency, whatever the computer's.
import { fileName } from "@/shared/file-name";
import { formatDocumentDate, formatDocumentMoney, formatDocumentNumber, formatDocumentPercent } from "@/shared/document-format";
import type { PartySnapshot } from "@/shared/business-documents";
import type { InvoiceRecord } from "./invoices-storage";
import { documentPayment, type PaymentSettings } from "./payment-details";
import { joined, presentRows, type DocumentParty, type DocumentRow, type SheetDocument } from "@/lib/printed-document";
import { documentKindTraits, noticeText } from "@/shared/business-documents";
import { amountInWords, documentUnit, documentWording } from "@/shared/document-wording";
import { printedTaxes } from "@/shared/tax-engine";
import { formatAddress } from "@/shared/address";

type InvoiceFacts = Pick<InvoiceRecord, "documentNumber" | "publicId">;

/** The human/legal document number: sequential when issued, the technical id on a draft. */
export const invoiceDisplayNumber = (invoice: InvoiceFacts): string => invoice.documentNumber ?? invoice.publicId;

/** A draft is saved unnumbered and waits to be issued. */
export const isDraftInvoice = (invoice: Pick<InvoiceRecord, "documentNumber">) => invoice.documentNumber == null;

/** Undoing an issue in History cancels the document; its number stays. */
export const isCancelledInvoice = (invoice: Pick<InvoiceRecord, "cancelledAt">) => invoice.cancelledAt != null;

/** The currency the document was issued in. */
export const invoiceCurrency = (invoice: Pick<InvoiceRecord, "totals" | "currency">) => invoice.totals.currency || invoice.currency;

/** The PDF's file name: the technical id and the document's title. */
export const invoiceFileName = (invoice: InvoiceRecord) => fileName(`${invoice.publicId} ${invoice.labels.title}`, "pdf");

/**
 * The email draft that goes with a document's PDF, in the document's language:
 * the customer's address on file (empty for the owner to fill in) and a
 * subject and body naming the document. The owner's mail app sends it, if they do.
 */
export function invoiceEmailDraft(invoice: InvoiceRecord) {
  const document = `${invoice.labels.title} ${invoiceDisplayNumber(invoice)}`;
  const issuer = invoice.issuerSnapshot?.name ?? "";
  const customer = invoice.customerSnapshot?.name;
  return {
    to: invoice.customerSnapshot?.email ?? "",
    subject: issuer ? `${document} — ${issuer}` : document,
    body: documentWording(invoice.language).email.body(customer, document, issuer),
  };
}

function party(title: string, snapshot: PartySnapshot, labels: InvoiceRecord["labels"], withContact = false): DocumentParty {
  return {
    title,
    name: snapshot.name || "—",
    lines: [formatAddress({ address: snapshot.address, postalCode: snapshot.postalCode, city: snapshot.city, region: snapshot.region, country: snapshot.country })].filter(Boolean),
    details: presentRows([
      [labels.contactName, withContact && snapshot.contactName],
      [labels.taxId, snapshot.taxId],
      [labels.taxOffice, snapshot.taxOffice],
      [labels.registryNumber ?? "", labels.registryNumber && snapshot.registryNumber],
      [labels.profession, snapshot.profession],
    ]),
  };
}

/** A delivery note's transport facts, printed instead of payment and totals. */
function deliveryRows(invoice: InvoiceRecord, locale: string): DocumentRow[] {
  const details = invoice.deliveryDetails ?? {};
  const wording = documentWording(invoice.language).delivery;
  const purpose = (details.purpose ?? "sale") as keyof typeof wording.purposes;
  return presentRows([
    [wording.vehiclePlate, details.vehiclePlate],
    [wording.movementPurpose, wording.purposes[purpose] ?? wording.purposes.sale],
    [wording.dispatchDate, details.dispatchDate && formatDocumentDate(details.dispatchDate, locale)],
    [wording.loadingAddress, details.loadingAddress],
    [wording.unloadingAddress, details.unloadingAddress],
  ]);
}

/**
 * The document as it prints, with the business's bank account when it is payable. Its words are in the
 * document's language, its dates and figures in the business's format (`locale`, Business.documentLocale).
 */
export function invoiceDocument(invoice: InvoiceRecord, paymentSettings: PaymentSettings | null | undefined, locale: string): SheetDocument {
  const { labels, language } = invoice;
  const wording = documentWording(language);
  const { template } = wording;
  const currency = invoiceCurrency(invoice);
  const money = (value: number | undefined) => formatDocumentMoney(value ?? 0, currency, locale);
  const { priced } = documentKindTraits(invoice.documentKind);
  const title = `${labels.title} ${invoiceDisplayNumber(invoice)}`;
  const payment = documentPayment(invoice, paymentSettings);
  const words = priced ? amountInWords(invoice.totals.payableAmount, currency, language) : null;

  return {
    layout: "sheet",
    title,
    author: invoice.issuerSnapshot.name,
    notice: noticeText(invoice.notice, language),
    stamp: isCancelledInvoice(invoice) ? template.cancelled : undefined,
    facts: [
      // The number its series allocated when it was issued; a draft has none yet.
      ...(invoice.sequenceNumber != null ? [[template.serialNumber, String(invoice.sequenceNumber)] as DocumentRow] : []),
      [labels.issueDate, formatDocumentDate(invoice.issueDate, locale)],
      ...(invoice.dueDate ? [[labels.dueDate, formatDocumentDate(invoice.dueDate, locale)] as DocumentRow] : []),
      [labels.currency, currency],
    ],
    badge: invoice.sourceSaleId || invoice.sourceId || invoice.issuerSnapshot.taxId || undefined,
    parties: [party(template.billedBy, invoice.issuerSnapshot, labels), party(template.billedTo, invoice.customerSnapshot, labels, true)],
    columns: { item: template.item, quantity: template.qty, ...(priced ? { unitPrice: template.price, total: template.total } : {}) },
    lines: invoice.lineItems.map((item) => {
      const taxes = printedTaxes(item.taxes, language);
      return {
        name: item.description,
        notes: [
          ...(item.notes ? [item.notes] : []),
          ...(priced
            ? // A line with no taxes prints its 0% rate.
              [taxes.label || `${labels.vatRate} ${formatDocumentPercent(item.vatRate, locale)}`, ...taxes.notes]
            : []),
        ],
        quantity: joined([formatDocumentNumber(item.quantity, locale), documentUnit(item.unit, item.quantity, language)]),
        ...(priced ? { unitPrice: money(item.unitPrice), total: money(item.grossAmount) } : {}),
      };
    }),
    details: [
      ...(invoice.sourceMetadata ?? []).map((item): DocumentRow => [
        wording.source[item.key],
        item.key === "rentalPeriod" ? item.value.split("/").map((date) => formatDocumentDate(date, locale)).join(" – ") : item.value,
      ]),
      ...(priced
        ? [[labels.paymentMethod, invoice.paymentMethod ? labels.paymentMethods[invoice.paymentMethod] : "—"] as DocumentRow]
        : deliveryRows(invoice, locale)),
      ...(payment
        ? presentRows([
            ["IBAN", payment.iban],
            [template.beneficiary, payment.beneficiary],
            ["BIC", payment.bic],
            [template.paymentReference, payment.rf],
          ])
        : []),
    ],
    notes: invoice.notes || undefined,
    totals: priced
      ? presentRows([
          [labels.subtotal, money(invoice.totals.netAmount)],
          [labels.discount, Math.abs(invoice.totals.discountAmount ?? 0) > 0 && money(invoice.totals.discountAmount)],
          [labels.totalVat, money(invoice.totals.vatAmount)],
        ])
      : [],
    total: priced ? [labels.grandTotal, money(invoice.totals.payableAmount)] : undefined,
    words: words ? [template.totalInWords, words] : undefined,
    fileName: invoiceFileName(invoice),
    ...invoiceEmailDraft(invoice),
  };
}
