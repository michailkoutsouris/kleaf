// The five kinds of business document and their document series, shared by
// the local service and the window. It imports only types, so the worker can
// import it too. Today's eight Greek document kinds map onto these five: every
// kind of invoice is an invoice, a retail or service receipt is a receipt.
import type { PaymentMethod } from "./vocabularies";

export const DOCUMENT_KINDS = ["invoice", "receipt", "credit_note", "delivery_note", "quote"] as const;
export type BusinessDocumentKind = (typeof DOCUMENT_KINDS)[number];

/** A kind's document series: the owner's prefix and whether numbering restarts each year. */
export type DocumentSeries = { kind: BusinessDocumentKind; prefix: string; yearlyReset: boolean };

/** The longest prefix a document series takes. */
export const DOCUMENT_PREFIX_MAX = 16;

/** The prefixes a business file starts with; the owner changes them in Settings. */
export const DEFAULT_DOCUMENT_PREFIXES: Record<BusinessDocumentKind, string> = {
  invoice: "INV",
  receipt: "RCT",
  credit_note: "CRN",
  delivery_note: "DLN",
  quote: "QUO",
};

/** Each kind's key in a country preset's `documentTitles`. */
const TITLE_KEYS: Record<BusinessDocumentKind, string> = {
  invoice: "invoice",
  receipt: "receipt",
  credit_note: "creditNote",
  delivery_note: "deliveryNote",
  quote: "quote",
};

/** Document titles by language, then by title key, as the business file keeps them from its country preset. */
export type DocumentTitles = Record<string, Record<string, string>>;

/** A kind's title in `language`, else in English, else in the first language the titles have. */
export function documentTitle(titles: DocumentTitles | null | undefined, kind: BusinessDocumentKind, language: string): string {
  const all = titles ?? {};
  const key = TITLE_KEYS[kind];
  return all[language]?.[key] ?? all.en?.[key] ?? Object.values(all).find((byKey) => byKey[key])?.[key] ?? "";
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
export const saleDocumentKind = (customer: { customerType?: string | null; companyName?: string | null } | null): "invoice" | "receipt" =>
  customer?.customerType === "business" || customer?.companyName ? "invoice" : "receipt";

/**
 * The payment method a source's document starts from, in the window and when a
 * caller leaves it out: a workshop job is paid at the counter, a vehicle by
 * transfer, a rental by the card it was booked on. A sale records its own.
 */
export const SOURCE_PAYMENT_METHOD = {
  vehicle_repair_order: "cash",
  vehicle_sale_listing: "transfer",
  vehicle_rental: "card",
} as const satisfies Record<string, PaymentMethod>;

/** Wording by language code. */
type Wording = Record<string, string>;

/** The business file's document-validity setting (settings `documentValidity`, seeded from its country preset). */
/**
 * The business-profile details an issued document prints, with their labels
 * (English keys the window translates). The service refuses to issue while one
 * is missing (BUSINESS_PROFILE_INCOMPLETE names them); the tax ID counts only
 * where the business country has one.
 */
export const ISSUER_DETAILS = {
  companyName: "Company Name",
  taxId: "Tax ID",
  street: "Street",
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
  "gemiNumber",
  "gemiOffice",
  "businessProfession",
  "street",
  "streetNumber",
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
  const street = [org.street, org.streetNumber].filter(Boolean).join(" ").trim() || undefined;
  return {
    name: org.companyName || "",
    taxId: org.taxId || undefined,
    taxOffice: org.taxOffice || undefined,
    gemiNumber: org.gemiNumber || undefined,
    gemiOffice: org.gemiOffice || undefined,
    profession: org.businessProfession || undefined,
    address: street,
    city: org.city || undefined,
    postalCode: org.postalCode || undefined,
    region: org.region || undefined,
    country,
  };
}

export type DocumentValidity = {
  requiresCertifiedChannel: boolean | null;
  notice: { text: Wording; canTurnOff: boolean; on: boolean } | null;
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
  const texts = Object.values(notice.text).filter(Boolean);
  if (notice.nonFiscal) return [...new Set(texts)].join(" / ");
  return notice.text[language] || notice.text.en || texts[0] || "";
}
