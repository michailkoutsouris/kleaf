// The five kinds of business document and their document series, shared by
// the local service and the window. Today's eight Greek document kinds map
// onto these five: every kind of invoice is an invoice, a retail or service
// receipt is a receipt.
import type { DocumentIssueKind } from "./vocabularies";
import { isBusinessCustomer } from "./customer-name";
import type { DocumentWording } from "./document-wording";
import { pickWording, type LineTax, type Wording } from "./tax-engine";
import { defineEnum } from "./vocabulary";
import { type DeliveryPurpose, type DeliveryStatus, type PaymentMethod } from "./vocabularies";

export const DOCUMENT_KINDS = ["invoice", "receipt", "credit_note", "delivery_note", "quote"] as const;
export type BusinessDocumentKind = (typeof DOCUMENT_KINDS)[number];

/** What a kind of document can do, so no caller compares kind literals. */
export interface DocumentKindTraits {
  /** It prints prices and totals (a delivery note moves goods, not money). */
  priced: boolean;
  /** It asks to be paid, so it prints the bank transfer details. */
  payable: boolean;
  /** A credit note can be issued against it. */
  creditable: boolean;
  /** It carries a delivery status (DELIVERY_MACHINE). */
  tracksDelivery: boolean;
  /** Its sign in the books: 1, -1 for a credit note, 0 when it never enters them. */
  booksSign: 1 | -1 | 0;
}

const DOCUMENT_KIND_TRAITS: Record<BusinessDocumentKind, DocumentKindTraits> = {
  invoice: { priced: true, payable: true, creditable: true, tracksDelivery: false, booksSign: 1 },
  receipt: { priced: true, payable: true, creditable: true, tracksDelivery: false, booksSign: 1 },
  credit_note: { priced: true, payable: false, creditable: false, tracksDelivery: false, booksSign: -1 },
  delivery_note: { priced: false, payable: false, creditable: false, tracksDelivery: true, booksSign: 0 },
  // A quote is an offer: its own table, never in the books.
  quote: { priced: true, payable: false, creditable: false, tracksDelivery: false, booksSign: 0 },
};

/** A stored kind's traits; an unknown kind can do nothing. */
export const documentKindTraits = (kind: string): DocumentKindTraits =>
  DOCUMENT_KIND_TRAITS[kind as BusinessDocumentKind] ??
  { priced: true, payable: false, creditable: false, tracksDelivery: false, booksSign: 0 };

const kindsWhere = (test: (traits: DocumentKindTraits) => boolean) =>
  DOCUMENT_KINDS.filter((kind) => test(DOCUMENT_KIND_TRAITS[kind]));

// The books rule, shared by the accountant export, the Invoices report and the
// Invoicing page: an issued document counts unless its kind stays out of the
// books; a draft (no number yet) and a cancelled document are void. A credit
// note counts negative.
/** Kinds that never enter the books. */
export const OFF_BOOKS_DOCUMENT_KINDS: readonly BusinessDocumentKind[] = kindsWhere((t) => t.booksSign === 0);
/** Kinds whose amounts count negative in the books. */
export const NEGATIVE_DOCUMENT_KINDS: readonly BusinessDocumentKind[] = kindsWhere((t) => t.booksSign === -1);
/** Does an issued document go in the books? */
export const inBooks = <D extends { documentNumber: string | null; documentKind: string; cancelledAt: unknown }>(
  doc: D,
): doc is D & { documentNumber: string } =>
  doc.documentNumber != null && doc.cancelledAt == null && documentKindTraits(doc.documentKind).booksSign !== 0;
/** The sign a booked document's amounts carry. */
export const booksSign = (kind: string): 1 | -1 => (documentKindTraits(kind).booksSign === -1 ? -1 : 1);

/** A kind's document series: the owner's prefix and whether numbering restarts each year. */
export type DocumentSeries = { kind: BusinessDocumentKind; prefix: string; yearlyReset: boolean };

/** The longest prefix a document series takes. */
export const DOCUMENT_PREFIX_MAX = 16;

/** The prefixes a business file starts with; the owner changes them in Settings. */
const DEFAULT_DOCUMENT_PREFIXES: Record<BusinessDocumentKind, string> = {
  invoice: "INV",
  receipt: "RCT",
  credit_note: "CRN",
  delivery_note: "DLN",
  quote: "QUO",
};

/** Document titles by language, then by document kind, as the business file keeps them from its country preset. */
export type DocumentTitles = Record<string, Partial<Record<BusinessDocumentKind, string>>>;

/** A kind's title in `language`, else in English, else in the first language the titles have. */
export function documentTitle(titles: DocumentTitles | null | undefined, kind: BusinessDocumentKind, language: string): string {
  const byLanguage = Object.fromEntries(Object.entries(titles ?? {}).map(([code, byKind]) => [code, byKind[kind] ?? ""]));
  return pickWording(byLanguage, language);
}

/** The document series as saved (settings `documentSeries`, by kind), each kind not saved at its default. */
export function readDocumentSeries(saved: unknown): DocumentSeries[] {
  const byKind = (saved ?? {}) as Partial<Record<BusinessDocumentKind, { prefix?: unknown; yearlyReset?: unknown }>>;
  return DOCUMENT_KINDS.map((kind) => ({
    kind,
    prefix: typeof byKind[kind]?.prefix === "string" ? (byKind[kind]!.prefix as string) : DEFAULT_DOCUMENT_PREFIXES[kind],
    yearlyReset: byKind[kind]?.yearlyReset === true,
  }));
}

/** "INV-00042", or "INV-2026-00042" in a series that restarts each year; no prefix leaves the number alone. */
export const formatDocumentNumber = (prefix: string, year: string | null, sequenceNumber: number) =>
  [prefix, year, String(sequenceNumber).padStart(5, "0")].filter(Boolean).join("-");

/** A customer sale's document: an invoice for a business customer, a receipt for anyone else. */
export const saleDocumentKind = (customer: { customerType?: string | null } | null): DocumentIssueKind =>
  isBusinessCustomer(customer) ? "invoice" : "receipt";

/**
 * The payment method a source's document starts from, in the window and when a
 * caller leaves it out: a workshop job is paid at the counter, a vehicle by
 * transfer, a rental by the card it was booked on, an accepted quote by transfer.
 * A sale records its own.
 */
export const SOURCE_PAYMENT_METHOD = {
  quote: "transfer",
  vehicle_repair_order: "cash",
  vehicle_sale_listing: "transfer",
  vehicle_rental: "card",
} as const satisfies Record<string, PaymentMethod>;

/**
 * The business-profile details an issued document prints, with their labels
 * (English keys the window translates). The service refuses to issue while one
 * is missing (BUSINESS_PROFILE_INCOMPLETE names them); the tax ID counts only
 * where the business country has one.
 */
export const ISSUER_DETAILS = {
  companyName: "Company name",
  taxId: "Tax ID",
  address: "Address",
  city: "City",
  postalCode: "Postal code",
} as const;

export type IssuerDetail = keyof typeof ISSUER_DETAILS;

/**
 * The issuer details missing from a profile before a document can freeze it:
 * every ISSUER_DETAILS field, the tax ID only where the business country has one.
 */
export function missingIssuerDetails(profile: IssuerProfile, hasTaxId: boolean): IssuerDetail[] {
  return (Object.keys(ISSUER_DETAILS) as IssuerDetail[]).filter(
    (field) => (field !== "taxId" || hasTaxId) && !profile[field]?.trim(),
  );
}

/** The business profile's columns (business_profile): the issuer details a document can print. */
export const ISSUER_FIELDS = [
  "companyName",
  "taxId",
  "taxOffice",
  "registryNumber",
  "registryOffice",
  "businessProfession",
  "address",
  "city",
  "postalCode",
  "region",
] as const;

export type IssuerField = (typeof ISSUER_FIELDS)[number];

/** The business profile's issuer details as stored (businessProfile); any may be blank. */
export type IssuerProfile = Partial<Record<IssuerField, string | null>>;

/** The issuer as a document prints it, frozen on an issued invoice and a quote that left draft. */
export type IssuerSnapshot = ReturnType<typeof buildIssuerSnapshot>;

/** `country`: the business country's two-letter code. */
export function buildIssuerSnapshot(org: IssuerProfile, country: string | undefined) {
  return {
    name: org.companyName || "",
    taxId: org.taxId || undefined,
    taxOffice: org.taxOffice || undefined,
    registryNumber: org.registryNumber || undefined,
    profession: org.businessProfession || undefined,
    address: org.address || undefined,
    city: org.city || undefined,
    postalCode: org.postalCode || undefined,
    region: org.region || undefined,
    country,
  };
}

/** The business file's document-validity setting (settings `documentValidity`, seeded from its country preset). */
export type DocumentValidity = {
  requiresCertifiedChannel: boolean | null;
  notice: { text: Wording; on: boolean } | null;
};

/** What a document carries about its validity: marked non-fiscal with its notice, a neutral notice, or nothing (null). */
export type DocumentNotice = { nonFiscal: boolean; text: Wording } | null;

/**
 * The notice a document issued now carries, from the document-validity
 * setting alone: where tax documents need certified software or an online
 * channel, every document is non-fiscal and carries the notice, which can't be
 * turned off; where self-issued documents are valid, none; with no known rule
 * (Other), the neutral notice while the owner keeps it on.
 */
export function documentNotice(validity: DocumentValidity | null | undefined): DocumentNotice {
  const notice = validity?.notice;
  if (!notice || validity.requiresCertifiedChannel === false) return null;
  if (validity.requiresCertifiedChannel) return { nonFiscal: true, text: notice.text };
  return notice.on ? { nonFiscal: false, text: notice.text } : null;
}

/**
 * The notice as a document prints it in `language`: a non-fiscal notice in
 * every language it has (the preset's own and English), the neutral one in the
 * document's language, else English, else its first. Empty for no notice.
 */
export function noticeText(notice: DocumentNotice | undefined, language: string): string {
  if (!notice) return "";
  if (notice.nonFiscal) return [...new Set(Object.values(notice.text).filter(Boolean))].join(" / ");
  return pickWording(notice.text, language);
}

// What an invoice record stores in its JSON columns (service/src/local/schema.ts
// `invoices`), read as they are by the window: one declaration for both sides.

/** The business document kinds an invoice record holds (quotes are the fifth, kept apart). */
export type InvoiceDocumentKind = Exclude<BusinessDocumentKind, "quote">;
/** Those kinds by their names in the interface. */
export const INVOICE_DOCUMENT_KINDS = defineEnum<InvoiceDocumentKind>({
  invoice: { label: "Invoice" },
  receipt: { label: "Receipt" },
  credit_note: { label: "Credit note" },
  delivery_note: { label: "Delivery note" },
});

/** A party as a document prints it: the issuer (IssuerSnapshot, `{}` on a draft) or the customer. */
export type PartySnapshot = Partial<IssuerSnapshot> & {
  contactName?: string;
  customerType?: string;
  email?: string;
  phone?: string;
  /** No customer: `name` is the document language's "Walk-in customer", re-worded when the language changes. */
  walkIn?: true;
};

/** One document line, carrying the taxes its source line was saved with. */
export interface DocumentLine {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountAmount: number;
  vatRate: number;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  notes?: string;
  /** None on a delivery note's unpriced line. */
  taxGroupId: string | null;
  taxes: LineTax[];
}

export interface DocumentTotals {
  netAmount: number;
  vatAmount: number;
  discountAmount: number;
  grossAmount: number;
  payableAmount: number;
  currency: string;
}

/** The wording a document snapshots as it is issued: its title, the fixed labels and payment methods, and its registry number's label where it has one. */
export type DocumentLabels = DocumentWording["labels"] & {
  paymentMethods: DocumentWording["paymentMethods"];
  title: string;
  registryNumber?: string;
};

/**
 * A detail about the document's source record (a sale's id, the vehicle): the
 * key of its label in the document wording (`source`), worded in the
 * document's language when shown, so a language change re-words it.
 */
/** One source detail printed on a document. Its value is stored as text; a rental period as its two raw dates, "from/to", which the document formats. */
export type SourceDetail = { key: keyof DocumentWording["source"]; value: string };

/** A delivery note's transport data and its issued → in_transit → delivered lifecycle. */
export interface DeliveryDetails {
  vehiclePlate?: string | null;
  loadingAddress?: string | null;
  unloadingAddress?: string | null;
  purpose?: DeliveryPurpose | null;
  dispatchDate?: string | null;
  dispatchTime?: string | null;
  status?: DeliveryStatus | null;
  deliveredAt?: number | null;
}
