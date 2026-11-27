// Invoices on the business file (ADR-0002): documents issued from customer
// sales (invoices, retail receipts and delivery notes) and credit notes against
// them, and the invoices of repair orders, vehicle sales and rentals. Each
// document is a snapshot of its source, numbered in its series
// (invoice_sequences) in the same write transaction as its History entry; the
// series number is unique, and a source has one live document. Nothing is
// emailed: the window saves the PDF and opens a mailto draft.
import { and, eq, isNull } from "drizzle-orm";

import { documentTitle, saleDocumentKind, type BusinessDocumentKind } from "../../../src/shared/business-documents";
import type { LineTax } from "../../../src/shared/tax-engine";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { allocatePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { RpcError } from "../lib/rpc-error";
import { buildCreateSyncFields } from "../lib/sync";
import { businessToday, sessionTimeZone } from "../lib/zonedDateTime";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runOrgMutation } from "../local/mutations";
import {
  businessProfile,
  customers,
  customerSaleItems,
  customerSales,
  invoices,
  repairOrders,
  vehicles,
  type BusinessProfile,
  type Customer,
  type CustomerSale,
  type CustomerSaleItem,
  type Invoice,
} from "../local/schema";
import { HttpError } from "../session";
import { allocateDocumentNumber, readDocumentSettings } from "./documentSeries";
import { dayCount, getRental, returnRental } from "./rentalAgreements";
import { consumePartStock, insertRepairOrderSale, listLineItems, type RepairOrder, type RepairOrderItem } from "./repairOrders";
import { readBusinessCurrency } from "./settings";
import type { LocalRpcHandler as RpcHandler, LocalSession } from "./types";
import { getActive, getListing, sellListing, vehicleHeadline } from "./vehicleSalesListings";

export type Language = "el" | "en";
export type PaymentMethod = "cash" | "card" | "transfer" | "other";

const DELIVERY_PURPOSES = new Set(["sale", "return", "storage", "internal_transfer"]);

export interface LineSnapshot {
  id: string; description: string; quantity: number; unit: string;
  unitPrice: number; discountAmount: number; vatRate: number;
  netAmount: number; vatAmount: number; grossAmount: number; notes?: string;
  /** The tax group and the taxes the source line was saved with (none on a document from before the tax engine). */
  taxGroupId?: string | null; taxes?: LineTax[];
}

/** The taxes a source line stored: the tax engine's (see src/shared/tax-engine.ts). */
type StoredTaxes = { taxGroupId: string | null; netAmount: number | null; taxAmount: number | null; lineTotal: number | null; taxes: unknown };

/** A document line carrying the taxes its source line was saved with. */
function taxedLine(line: Omit<LineSnapshot, "vatRate" | "netAmount" | "vatAmount" | "grossAmount">, stored: StoredTaxes): LineSnapshot {
  const taxes = (stored.taxes as LineTax[] | null) ?? [];
  // shortcut: vatRate adds up the taxed codes' rates (approximate for an applyOnTop group) for the accountant export's breakdown by rate; key that breakdown by tax code when a compound-tax country needs it.
  const vatRate = taxes.reduce((sum, tax) => sum + (tax.amount ? tax.rate : 0), 0);
  return {
    ...line, vatRate, taxGroupId: stored.taxGroupId, taxes,
    netAmount: Number(stored.netAmount), vatAmount: Number(stored.taxAmount ?? 0), grossAmount: Number(stored.lineTotal ?? 0),
  };
}

export const roundMoney = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
export const opt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
/** A given date ("YYYY-MM-DD", or the date part of a date and time), else `today` in the business time zone. */
export const normalizeDate = (v: string | undefined, today: string) => { const n = opt(v); return n ? n.split("T")[0] || n : today; };

export function buildResponse<T extends { publicId: string }>(row: T) {
  return { ...row, id: row.publicId };
}

/** The business profile's issuer details; empty when the owner has not saved one. */
type IssuerDetails = Partial<Pick<BusinessProfile, "companyName" | "taxId" | "taxOffice" | "gemiNumber" | "gemiOffice" | "businessProfession" | "street" | "streetNumber" | "city" | "postalCode" | "region">>;

/** `country`: the business country's two-letter code. */
export function buildIssuerSnapshot(org: IssuerDetails, country: string | undefined) {
  const street = [org.street, org.streetNumber].filter(Boolean).join(" ").trim() || undefined;
  return {
    name: org.companyName || "",
    taxId: org.taxId || undefined,
    taxOffice: org.taxOffice || org.gemiOffice || undefined,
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

/** The customer fields a document copies. */
export type CustomerDetails = Pick<
  Customer,
  "publicId" | "customerType" | "companyName" | "fullName" | "taxId" | "taxOffice" | "address" | "city" | "postalCode" | "country" | "countryCode" | "email" | "phone"
>;

export function buildCustomerSnapshot(customer: CustomerDetails | null, fallbackName?: string) {
  if (!customer) return { name: fallbackName || "Walk-in customer", customerType: "individual" };
  const customerType = customer.customerType === "business" || customer.companyName ? "business" : "individual";
  return {
    name: customerType === "business" ? customer.companyName || customer.fullName : customer.fullName,
    contactName: customerType === "business" ? customer.fullName || undefined : undefined,
    customerType,
    taxId: customer.taxId || undefined,
    taxOffice: customer.taxOffice || undefined,
    address: customer.address || undefined,
    city: customer.city || undefined,
    postalCode: customer.postalCode || undefined,
    country: customer.country || customer.countryCode || undefined,
    email: customer.email || undefined,
    phone: customer.phone || undefined,
  };
}

/** A document's fixed wording in its language, apart from the title. */
export function documentLabels(language: Language) {
  const shared = language === "en"
    ? { invoiceNumber: "Document No.", issueDate: "Issue date", dueDate: "Due date", issuer: "Issuer", customer: "Customer", contactName: "Contact", taxId: "VAT / Tax ID", taxOffice: "Tax office", gemi: "GEMI", profession: "Profession", address: "Address", description: "Description", quantity: "Qty", unit: "Unit", unitPrice: "Unit price", discount: "Discount", vatRate: "VAT", net: "Net", vat: "VAT amount", gross: "Total", subtotal: "Net subtotal", totalVat: "VAT total", grandTotal: "Amount due", paymentMethod: "Payment method", notes: "Notes", sourceMetadata: "Source details", currency: "Currency" }
    : { invoiceNumber: "Αρ. παραστατικού", issueDate: "Ημερομηνία έκδοσης", dueDate: "Ημερομηνία λήξης", issuer: "Εκδότης", customer: "Πελάτης", contactName: "Επαφή", taxId: "ΑΦΜ", taxOffice: "ΔΟΥ", gemi: "ΓΕΜΗ", profession: "Επάγγελμα", address: "Διεύθυνση", description: "Περιγραφή", quantity: "Ποσ.", unit: "Μον.", unitPrice: "Τιμή μον.", discount: "Έκπτωση", vatRate: "ΦΠΑ", net: "Καθαρή αξία", vat: "Ποσό ΦΠΑ", gross: "Σύνολο", subtotal: "Καθαρή αξία", totalVat: "Σύνολο ΦΠΑ", grandTotal: "Πληρωτέο", paymentMethod: "Τρόπος πληρωμής", notes: "Σημειώσεις", sourceMetadata: "Στοιχεία πηγής", currency: "Νόμισμα" };
  const paymentMethods: Record<PaymentMethod, string> = language === "en"
    ? { cash: "Cash", card: "Card", transfer: "Bank transfer", other: "Other" }
    : { cash: "Μετρητά", card: "Κάρτα", transfer: "Τραπεζική μεταφορά", other: "Άλλο" };
  return { ...shared, paymentMethods };
}

/** A document's wording: its title from the business file's document titles (the country preset's), the rest in its language. */
async function buildLabels(db: Db, organizationId: string, language: Language, kind: BusinessDocumentKind) {
  const { titles } = await readDocumentSettings(db, organizationId);
  return { ...documentLabels(language), title: documentTitle(titles, kind, language) };
}

/** A document's language: English when asked for, otherwise Greek, the default of the documents' two languages. */
export const documentLanguage = (value: unknown): Language => (value === "en" ? "en" : "el");

/** The fixed wording the issuing paths write into a document, by its English text, in each document language. */
const DOCUMENT_TEXT: Record<string, Record<Language, string>> = {
  "Sale ID": { en: "Sale ID", el: "Αρ. πώλησης" },
  "Repair order ID": { en: "Repair order ID", el: "Αρ. εντολής" },
  "Listing ID": { en: "Listing ID", el: "Αρ. καταχώρισης" },
  "Rental ID": { en: "Rental ID", el: "Αρ. μίσθωσης" },
  Vehicle: { en: "Vehicle", el: "Όχημα" },
  Plate: { en: "Plate", el: "Πινακίδα" },
  "Rental period": { en: "Rental period", el: "Περίοδος μίσθωσης" },
  "Pickup mileage": { en: "Pickup mileage", el: "Χλμ. παραλαβής" },
  "Return mileage": { en: "Return mileage", el: "Χλμ. επιστροφής" },
  VIN: { en: "VIN", el: "VIN" },
  "Credits document": { en: "Credits document", el: "Πιστώνει παραστατικό" },
  "Walk-in customer": { en: "Walk-in customer", el: "Πελάτης λιανικής" },
  "Repair work": { en: "Repair work", el: "Εργασία επισκευής" },
  Rental: { en: "Rental", el: "Μίσθωση" },
};

/** `text` (its English, or already in a document language) in `language`; wording it doesn't know stays as it is. */
function documentText(text: string, language: Language) {
  const entry = DOCUMENT_TEXT[text] ?? Object.values(DOCUMENT_TEXT).find((e) => e.el === text);
  return entry?.[language] ?? text;
}

function translateSourceMetadataLabels(metadata: Array<{ label: string; value: string }> | undefined, language: Language) {
  if (!metadata?.length) return metadata;
  return metadata.map((i) => ({ ...i, label: documentText(i.label, language) }));
}

/** A date as a document prints it, in its language (as formatInvoiceDate does on screen); a date-only value is that calendar day. */
function documentDate(value: string, language: Language, timeZone: string) {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  const zone = /^\d{4}-\d{2}-\d{2}$/.test(value) ? "UTC" : timeZone;
  return new Intl.DateTimeFormat(language, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: zone }).format(at);
}

export function calculateTotals(lines: LineSnapshot[], a: { totalOverride?: number; extraDiscountAmount?: number } = {}) {
  const lineNet = roundMoney(lines.reduce((s, l) => s + l.netAmount, 0));
  const lineVat = roundMoney(lines.reduce((s, l) => s + l.vatAmount, 0));
  const lineGross = roundMoney(lines.reduce((s, l) => s + l.grossAmount, 0));
  const lineDiscount = roundMoney(lines.reduce((s, l) => s + l.discountAmount, 0));
  const extraDiscount = roundMoney(a.extraDiscountAmount ?? 0);
  const grossTotal = roundMoney(typeof a.totalOverride === "number" ? a.totalOverride : Math.max(0, lineGross - extraDiscount));
  return {
    netAmount: roundMoney(Math.max(0, lineNet - extraDiscount)),
    vatAmount: lineVat,
    discountAmount: roundMoney(lineDiscount + extraDiscount),
    grossAmount: grossTotal,
    payableAmount: grossTotal,
  };
}

export function lineFromGross(a: { id: string; description: string; quantity?: number; unit?: string; unitPrice?: number; discountAmount?: number; vatRate?: number; grossAmount?: number; notes?: string }): LineSnapshot {
  const quantity = Math.max(1, Number(a.quantity ?? 1));
  const vatRate = Math.max(0, Number(a.vatRate ?? 0));
  const grossAmount = roundMoney(Math.max(0, Number(a.grossAmount ?? quantity * Number(a.unitPrice ?? 0) - Number(a.discountAmount ?? 0))));
  const netAmount = roundMoney(grossAmount / (1 + vatRate / 100));
  return {
    id: a.id, description: a.description, quantity, unit: a.unit || "pcs",
    unitPrice: roundMoney(Number(a.unitPrice ?? grossAmount / quantity)),
    discountAmount: roundMoney(Number(a.discountAmount ?? 0)),
    vatRate, netAmount, vatAmount: roundMoney(grossAmount - netAmount), grossAmount, notes: a.notes,
  };
}

export function lineFromNet(a: { id: string; description: string; quantity?: number; unit?: string; unitPrice?: number; discountAmount?: number; vatRate?: number; netAmount?: number; notes?: string | null }): LineSnapshot {
  const quantity = Math.max(1, Number(a.quantity ?? 1));
  const vatRate = Math.max(0, Number(a.vatRate ?? 0));
  const netAmount = roundMoney(Math.max(0, Number(a.netAmount ?? quantity * Number(a.unitPrice ?? 0) - Number(a.discountAmount ?? 0))));
  const vatAmount = roundMoney(netAmount * (vatRate / 100));
  return {
    id: a.id, description: a.description, quantity, unit: a.unit || "pcs",
    unitPrice: roundMoney(Number(a.unitPrice ?? netAmount / quantity)),
    discountAmount: roundMoney(Number(a.discountAmount ?? 0)),
    vatRate, netAmount, vatAmount, grossAmount: roundMoney(netAmount + vatAmount), notes: a.notes ?? undefined,
  };
}

// ── reads on the business file ─────────────────────────────────────────────

async function loadBusinessProfile(db: Db, orgId: string): Promise<IssuerDetails> {
  const [row] = await db.select().from(businessProfile).where(eq(businessProfile.organizationId, orgId)).limit(1);
  return row ?? {};
}

/** An invoice is issued in the business currency, so one must be chosen first. */
async function loadCurrency(db: Db, orgId: string) {
  const currency = await readBusinessCurrency(db, orgId);
  if (!currency) throw new HttpError(400, "Choose the business currency in Settings before issuing documents");
  return currency;
}

async function getInvoiceByPublicId(db: Db, orgId: string, pid: unknown): Promise<Invoice | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const [row] = await db.select().from(invoices).where(and(eq(invoices.organizationId, orgId), eq(invoices.publicId, norm))).limit(1);
  return row ?? null;
}

async function findActiveInvoiceBySource(db: Db, orgId: string, sourceType: string, sourcePublicId: string) {
  const rows = await db.select().from(invoices).where(
    and(eq(invoices.organizationId, orgId), eq(invoices.sourceType, sourceType), eq(invoices.sourcePublicId, sourcePublicId)),
  );
  return rows.filter((r) => r.deletedAt == null).sort((l, r) => Number(r.createdAt) - Number(l.createdAt))[0] ?? null;
}

/** A live customer sale with its live lines and live customer, or 404. */
async function loadSale(db: Db, orgId: string, salePublicId: string, expectedVersion: number | undefined) {
  const [sale] = await db.select().from(customerSales)
    .where(and(eq(customerSales.organizationId, orgId), eq(customerSales.publicId, salePublicId))).limit(1);
  if (!sale || sale.deletedAt != null) throw new HttpError(404, "Customer sale not found");
  if (expectedVersion !== undefined && sale.version !== expectedVersion) {
    throw new RpcError({
      status: 409, code: "VERSION_CONFLICT", message: "The customer sale changed since it was loaded.",
      details: { expectedVersion, currentVersion: sale.version, tombstone: false },
    });
  }
  const items = (await db.select().from(customerSaleItems)
    .where(and(eq(customerSaleItems.organizationId, orgId), eq(customerSaleItems.customerSaleId, sale.publicId))))
    .filter((item) => item.deletedAt == null);
  let customer: Customer | null = null;
  if (sale.customerPublicId) {
    const [row] = await db.select().from(customers)
      .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, sale.customerPublicId))).limit(1);
    customer = row && row.deletedAt == null ? row : null;
  }
  return { sale, items, customer };
}

/** The one line of the sale a vehicle sale or a rental recorded, with its taxes, and the sale's amount. */
async function recordedSaleLine(db: Db, orgId: string, salePublicId: string | null) {
  const { sale, items } = await loadSale(db, orgId, String(salePublicId), undefined);
  const [line] = saleDocumentLines(sale, items);
  return { line, amount: Number(sale.amount ?? line.grossAmount) };
}

// ── issuing a document ─────────────────────────────────────────────────────

interface BuildArgs {
  session: LocalSession;
  sourceType: string;
  sourcePublicId: string;
  sourceSalePublicId?: string;
  documentKind: BusinessDocumentKind;
  /** Any value; documentLanguage settles it. Source labels and fallbacks are given in English and written in it. */
  language?: unknown;
  issueDate?: string;
  dueDate?: string;
  currency: string;
  paymentMethod?: PaymentMethod;
  customer: Customer | null;
  lineItems: LineSnapshot[];
  sourceMetadata?: Array<{ label: string; value: string }>;
  notes?: string;
  totalOverride?: number;
  /** A discount on the whole document (a repair order's), after the lines'. */
  extraDiscountAmount?: number;
  syncId?: string;
  clientMutationId?: string;
  /** Credit notes: publicId of the credited invoice. */
  relatedInvoicePublicId?: string;
  /** Credit notes copy the ORIGINAL document's customer snapshot verbatim
   *  (snapshot semantics — the counterparty as invoiced, not as edited since). */
  customerSnapshotOverride?: unknown;
  /** Delivery notes: transport data (plate, addresses, purpose, dispatch). */
  deliveryDetails?: unknown;
  /** Saved unnumbered, without issuer details, for the owner to issue later. */
  draft?: boolean;
}

const ISSUER_DETAILS = { companyName: "company name", taxId: "tax ID", street: "street", city: "city", postalCode: "postal code" } as const;

/**
 * The business profile, refused while it lacks a detail an issued document
 * prints: the name, address, city and postal code, and the tax ID where the
 * business country has one (its preset's tax-ID format, in settings).
 */
async function requireIssuer(db: Db, organizationId: string) {
  const profile = await loadBusinessProfile(db, organizationId);
  const { hasTaxId, country, notice } = await readDocumentSettings(db, organizationId);
  const missing = (Object.keys(ISSUER_DETAILS) as Array<keyof typeof ISSUER_DETAILS>).filter(
    (field) => (field !== "taxId" || hasTaxId) && !profile[field]?.trim(),
  );
  if (missing.length > 0) {
    throw new RpcError({
      status: 409,
      code: "BUSINESS_PROFILE_INCOMPLETE",
      message: `Fill in the business profile before issuing: ${missing.map((field) => ISSUER_DETAILS[field]).join(", ")}`,
      details: { missing },
    });
  }
  return { profile, country, notice };
}

/**
 * What issuing writes: the next number in the kind's series for the
 * document's date, and the issuer details and validity notice as they are now.
 */
async function issueFields(db: Db, organizationId: string, kind: BusinessDocumentKind, issueDate: string) {
  const { profile, country, notice } = await requireIssuer(db, organizationId);
  const issuer = buildIssuerSnapshot(profile, country);
  return { ...(await allocateDocumentNumber(db, organizationId, kind, issueDate)), issuerSnapshot: issuer, notice };
}

async function insertInvoiceSnapshot(db: Db, args: BuildArgs) {
  const orgId = args.session.organizationId;
  const existing = await findActiveInvoiceBySource(db, orgId, args.sourceType, args.sourcePublicId);
  if (existing) return buildResponse(existing);

  const now = Date.now();
  const language = documentLanguage(args.language);
  const totals = {
    ...calculateTotals(args.lineItems, { totalOverride: args.totalOverride, extraDiscountAmount: args.extraDiscountAmount }),
    currency: args.currency,
  };
  const publicId = await allocatePublicId("invoices", async (c) => (await getInvoiceByPublicId(db, orgId, c)) != null);
  const issueDate = normalizeDate(args.issueDate, businessToday(args.session));
  // A draft shows the notice it would be issued with now; issuing takes it again.
  const issue = args.draft
    ? { issuerSnapshot: {}, notice: (await readDocumentSettings(db, orgId)).notice }
    : await issueFields(db, orgId, args.documentKind, issueDate);
  const labels = await buildLabels(db, orgId, language, args.documentKind);
  await db.insert(invoices).values({
    organizationId: orgId,
    publicId,
    ...issue,
    createdAt: now,
    ...buildCreateSyncFields({ now, syncId: args.syncId }),
    sourceType: args.sourceType,
    sourcePublicId: args.sourcePublicId,
    sourceSalePublicId: args.sourceSalePublicId,
    documentKind: args.documentKind,
    relatedInvoicePublicId: args.relatedInvoicePublicId,
    template: "vercel_light",
    language,
    issueDate,
    dueDate: opt(args.dueDate),
    currency: args.currency,
    paymentMethod: args.paymentMethod,
    customerSnapshot: args.customerSnapshotOverride ?? buildCustomerSnapshot(args.customer, documentText("Walk-in customer", language)),
    lineItems: args.lineItems,
    totals,
    labels,
    sourceMetadata: translateSourceMetadataLabels(args.sourceMetadata, language),
    notes: opt(args.notes),
    deliveryDetails: args.deliveryDetails,
  });
  const created = (await getInvoiceByPublicId(db, orgId, publicId))!;
  await logEntityActivity(
    { db, session: args.session, args: { clientMutationId: args.clientMutationId } },
    { action: "create", entityType: "invoice", before: null, after: created },
  );
  return buildResponse(created);
}

/** A document mutation's receipt: the document and what it touched. */
const issued = (result: ReturnType<typeof buildResponse<Invoice>>) => ({
  result,
  entityKinds: ["invoices"],
  touchedSyncIds: [String(result.syncId ?? result.publicId)],
});

const mutation = (session: LocalSession, operationName: string, args: Record<string, any>) => ({
  organizationId: session.organizationId,
  operationName,
  clientMutationId: String(args.clientMutationId ?? ""),
  request: args,
  expectedVersion: args.expectedVersion,
  deviceId: args.deviceId,
  actorUserId: session.userId,
  policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } as const,
});

/** A version-checked update of one live document, logged to History. */
async function updateInvoice(db: Db, session: LocalSession, args: Record<string, any>, inv: Invoice, expectedVersion: number | undefined, set: Partial<Invoice>) {
  const rows = await db.update(invoices).set({
    ...set,
    updatedAt: Date.now(),
    version: atomicVersionIncrement(invoices.version),
  }).where(and(
    eq(invoices.organizationId, session.organizationId),
    eq(invoices.publicId, inv.publicId),
    eq(invoices.version, expectedVersion ?? inv.version),
    isNull(invoices.deletedAt),
  )).returning();
  const updated = await resolveConditionalWrite({
    updated: rows,
    expectedVersion: expectedVersion ?? inv.version,
    loadCurrent: () => getInvoiceByPublicId(db, session.organizationId, inv.publicId),
    safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }),
  });
  await logEntityActivity({ db, session, args }, { action: "update", entityType: "invoice", before: inv, after: updated });
  return updated;
}

// ── handlers ────────────────────────────────────────────────────────────────

const listInvoices: RpcHandler = async ({ db, session }) => {
  const rows = await db.select().from(invoices).where(eq(invoices.organizationId, session.organizationId));
  return rows
    .filter((r) => r.deletedAt == null)
    .sort((l, r) => (r.issueDate ?? "").localeCompare(l.issueDate ?? "") || Number(r.createdAt) - Number(l.createdAt))
    .map(buildResponse);
};

const getInvoice: RpcHandler = async ({ db, session, args }) => {
  const inv = await getInvoiceByPublicId(db, session.organizationId, args.id);
  return inv && inv.deletedAt == null ? buildResponse(inv) : null;
};

const deleteInvoice: RpcHandler = async ({ pool, session, args }) =>
  runOrgMutation({ pool, ...mutation(session, "invoices.deleteInvoice", args) }, async ({ tx, expectedVersion }) => {
    const inv = await getInvoiceByPublicId(tx, session.organizationId, args.id);
    if (!inv) throw new HttpError(404, "Invoice not found");
    const result = { success: true };
    if (inv.deletedAt != null) return { result, entityKinds: ["invoices"], touchedSyncIds: [String(inv.syncId ?? inv.publicId)] };
    const now = Date.now();
    const rows = await tx.update(invoices).set({
      deletedAt: now,
      updatedAt: now,
      version: atomicVersionIncrement(invoices.version),
    }).where(and(
      eq(invoices.organizationId, session.organizationId),
      eq(invoices.publicId, inv.publicId),
      eq(invoices.version, expectedVersion ?? inv.version),
      isNull(invoices.deletedAt),
    )).returning();
    await resolveConditionalWrite({
      updated: rows,
      expectedVersion: expectedVersion ?? inv.version,
      loadCurrent: () => getInvoiceByPublicId(tx, session.organizationId, inv.publicId),
      safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }),
    });
    await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "invoice", before: inv, after: null });
    return { result, entityKinds: ["invoices"], touchedSyncIds: [String(inv.syncId ?? inv.publicId)] };
  });

const updateInvoiceLanguage: RpcHandler = async ({ pool, session, args }) =>
  runOrgMutation({ pool, ...mutation(session, "invoices.updateInvoiceLanguage", args) }, async ({ tx, expectedVersion }) => {
    const inv = await getInvoiceByPublicId(tx, session.organizationId, args.id);
    if (!inv || inv.deletedAt != null) throw new HttpError(404, "Invoice not found");
    const language = documentLanguage(args.language);
    const sourceMetadata = translateSourceMetadataLabels(inv.sourceMetadata as Array<{ label: string; value: string }> | undefined, language);
    const updated = await updateInvoice(tx, session, args, inv, expectedVersion, {
      language,
      labels: await buildLabels(tx, session.organizationId, language, inv.documentKind as BusinessDocumentKind),
      ...(sourceMetadata ? { sourceMetadata } : {}),
    });
    return issued(buildResponse(updated));
  });

/** A customer sale's lines as a document shows them (also the accountant export's row for a sale with no document). */
export function saleDocumentLines(sale: CustomerSale, items: CustomerSaleItem[]): LineSnapshot[] {
  if (items.length === 0) {
    return [lineFromGross({ id: sale.publicId, description: `Customer sale ${sale.publicId}`, grossAmount: Number(sale.amount ?? 0) })];
  }
  return items.map((item) => {
    const line = lineFromGross({
      id: item.publicId, description: item.name ?? item.notes ?? "Line item",
      quantity: Number(item.quantity ?? 1), unit: item.unitLabel ?? "pcs",
      unitPrice: Number(item.unitPrice ?? 0), discountAmount: Number(item.discountAmount ?? 0),
      vatRate: Number(item.vatRate ?? 0), grossAmount: Number(item.lineTotal ?? 0), notes: item.notes ?? undefined,
    });
    // Lines saved before the tax engine keep a single rate instead of their taxes.
    return item.netAmount == null ? line : taxedLine(line, item);
  });
}

const createCustomerSaleInvoice: RpcHandler = async ({ pool, session, args }) => {
  const saleNorm = safeNormalizePublicId(args.id);
  if (!saleNorm) throw new HttpError(404, "Customer sale not found");
  return runOrgMutation({ pool, ...mutation(session, "invoices.createCustomerSaleInvoice", args) }, async ({ tx, expectedVersion }) => {
    const orgId = session.organizationId;
    const existing = await findActiveInvoiceBySource(tx, orgId, "customer_sale", saleNorm);
    if (existing) return issued(buildResponse(existing));
    const { sale, items, customer } = await loadSale(tx, orgId, saleNorm, expectedVersion);
    const currency = await loadCurrency(tx, orgId);
    const lines = saleDocumentLines(sale, items);
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "customer_sale", sourcePublicId: sale.publicId, sourceSalePublicId: sale.publicId,
      documentKind: (args.kind as "invoice" | "receipt" | undefined) ?? saleDocumentKind(customer), language: args.language,
      issueDate: args.issueDate ?? sale.saleDate ?? undefined, dueDate: args.dueDate,
      currency, paymentMethod: sale.paymentMethod as PaymentMethod | undefined,
      customer, lineItems: lines,
      sourceMetadata: [{ label: "Sale ID", value: sale.publicId }],
      notes: args.notes ?? sale.notes ?? undefined,
      totalOverride: Number(sale.amount ?? calculateTotals(lines).grossAmount),
      syncId: args.syncId, clientMutationId: args.clientMutationId,
    });
    return issued(result);
  });
};

// ── repair orders ──────────────────────────────────────────────────────────

/** A live repair order with its live lines, vehicle and customer, or 404. */
async function loadRepairOrderSource(db: Db, orgId: string, publicId: string) {
  const [ro] = await db.select().from(repairOrders)
    .where(and(eq(repairOrders.organizationId, orgId), eq(repairOrders.publicId, publicId))).limit(1);
  if (!ro || ro.deletedAt != null || ro.isActive === false) throw new HttpError(404, "Repair order not found");
  const items = await listLineItems(db, orgId, ro.publicId);
  const [vehicle] = await db.select().from(vehicles)
    .where(and(eq(vehicles.organizationId, orgId), eq(vehicles.publicId, ro.vehicleId), isNull(vehicles.deletedAt))).limit(1);
  let customer: Customer | null = null;
  if (ro.customerPublicId) {
    const [row] = await db.select().from(customers)
      .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, ro.customerPublicId))).limit(1);
    customer = row && row.deletedAt == null ? row : null;
  }
  return { repairOrder: ro, vehicle: vehicle ?? null, customer, items };
}

function repairLine(item: RepairOrderItem, language: Language): LineSnapshot {
  const line = {
    id: item.publicId, description: item.description ?? item.notes ?? documentText("Repair work", language),
    // The same unit codes as the order's sale (insertRepairOrderSale).
    quantity: Number(item.quantity ?? 1), unit: item.lineType === "labor" ? "hour" : "pcs",
    unitPrice: Number(item.unitPrice ?? 0), discountAmount: Number(item.discountAmount ?? 0), notes: item.notes ?? undefined,
  };
  // A line saved before the tax engine stored its net as its total, with a single rate on top.
  return item.netAmount == null
    ? lineFromNet({ ...line, vatRate: Number(item.vatRate ?? 0), netAmount: Number(item.lineTotal ?? 0) })
    : taxedLine(line, item);
}

/**
 * The repair order's sale, recorded once beside its document: an order not
 * completed takes its parts out of stock now (a completed one took them
 * already), the sale records each line at its gross, and the order is invoiced.
 */
async function ensureRepairOrderSale(db: Db, session: LocalSession, args: Record<string, any>, a: {
  repairOrder: RepairOrder; items: RepairOrderItem[]; customer: Customer; paymentMethod: PaymentMethod; issueDate: string;
}): Promise<RepairOrder> {
  const ro = a.repairOrder;
  if (ro.status === "invoiced" && ro.customerSaleId) return ro;
  const orgId = session.organizationId;
  if (ro.status !== "completed") {
    await consumePartStock(db, { organizationId: orgId, ro, now: Date.now(), stockMovements: args.stockMovements ?? undefined });
  }
  const salePublicId = await insertRepairOrderSale(db, {
    orgId, ro, customerPublicId: a.customer.publicId, saleDate: a.issueDate, paymentMethod: a.paymentMethod, items: a.items,
  });
  const rows = await db.update(repairOrders).set({
    status: "invoiced", closedAt: ro.closedAt ?? a.issueDate,
    customerSaleId: salePublicId, customerSalePublicId: salePublicId,
    updatedAt: Date.now(),
    version: atomicVersionIncrement(repairOrders.version),
  }).where(and(eq(repairOrders.id, ro.id), eq(repairOrders.version, ro.version), isNull(repairOrders.deletedAt))).returning();
  const invoiced = await resolveConditionalWrite({
    updated: rows,
    expectedVersion: ro.version,
    loadCurrent: async () => (await db.select().from(repairOrders).where(eq(repairOrders.id, ro.id)).limit(1))[0] ?? null,
    safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }),
  });
  await logEntityActivity({ db, session, args }, { action: "update", entityType: "repair_order", before: ro, after: invoiced });
  return invoiced;
}

const createRepairOrderInvoice: RpcHandler = async ({ pool, session, args }) => {
  const roNorm = safeNormalizePublicId(args.id);
  if (!roNorm) throw new HttpError(404, "Repair order not found");
  return runOrgMutation({ pool, ...mutation(session, "invoices.createRepairOrderInvoice", args) }, async ({ tx, expectedVersion }) => {
    const orgId = session.organizationId;
    const active = await findActiveInvoiceBySource(tx, orgId, "vehicle_repair_order", roNorm);
    if (active) return issued(buildResponse(active));
    const source = await loadRepairOrderSource(tx, orgId, roNorm);
    if (expectedVersion !== undefined && source.repairOrder.version !== expectedVersion) {
      throw new RpcError({
        status: 409, code: "VERSION_CONFLICT", message: "The repair order changed since it was loaded.",
        details: { expectedVersion, currentVersion: source.repairOrder.version, tombstone: false },
      });
    }
    if (!source.customer) throw new HttpError(409, "Repair order must have a customer to invoice");
    const currency = await loadCurrency(tx, orgId);
    const paymentMethod = (args.paymentMethod ?? "cash") as PaymentMethod;
    const issueDate = normalizeDate(args.issueDate ?? source.repairOrder.closedAt ?? undefined, businessToday(session));
    const repairOrder = await ensureRepairOrderSale(tx, session, args, { ...source, customer: source.customer, paymentMethod, issueDate });
    const lines = source.items.map((item) => repairLine(item, documentLanguage(args.language)));
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "vehicle_repair_order", sourcePublicId: repairOrder.publicId,
      sourceSalePublicId: repairOrder.customerSalePublicId ?? undefined,
      documentKind: saleDocumentKind(source.customer),
      language: args.language, issueDate, dueDate: args.dueDate, currency, paymentMethod,
      customer: source.customer, lineItems: lines,
      sourceMetadata: [
        { label: "Repair order ID", value: repairOrder.publicId },
        { label: "Vehicle", value: vehicleHeadline(source.vehicle) },
        ...(source.vehicle?.vin ? [{ label: "VIN", value: source.vehicle.vin }] : []),
        ...(source.vehicle?.licensePlate ? [{ label: "Plate", value: source.vehicle.licensePlate }] : []),
      ],
      notes: args.notes ?? repairOrder.notes ?? undefined,
      totalOverride: Number(repairOrder.totalAmount ?? calculateTotals(lines).grossAmount),
      extraDiscountAmount: Number(repairOrder.discountAmount ?? 0),
      syncId: args.syncId, clientMutationId: args.clientMutationId,
    });
    return {
      result,
      entityKinds: ["invoices", "repairOrders", "customerSales", "customerSaleItems", "inventoryItems", "inventoryStockMovements"],
      touchedSyncIds: [String(result.syncId ?? result.publicId), String(repairOrder.syncId ?? repairOrder.publicId)],
    };
  });
};

// ── vehicle sales and rentals ──────────────────────────────────────────────

type Vehicle = typeof vehicles.$inferSelect;

const versionConflict = (what: string, expectedVersion: number, currentVersion: number) =>
  new RpcError({
    status: 409, code: "VERSION_CONFLICT", message: `The ${what} changed since it was loaded.`,
    details: { expectedVersion, currentVersion, tombstone: false },
  });

/** A listing's invoice: sells the vehicle first when the listing is not sold yet, then issues its document. */
const createVehicleSaleInvoice: RpcHandler = async ({ pool, session, args }) => {
  const listingNorm = safeNormalizePublicId(args.id);
  if (!listingNorm) throw new HttpError(404, "Listing not found");
  return runOrgMutation({ pool, ...mutation(session, "invoices.createVehicleSaleInvoice", args) }, async ({ tx, expectedVersion }) => {
    const orgId = session.organizationId;
    const active = await findActiveInvoiceBySource(tx, orgId, "vehicle_sale_listing", listingNorm);
    if (active) return issued(buildResponse(active));
    let listing = await getListing(tx, orgId, listingNorm);
    if (!listing || listing.deletedAt != null || listing.isActive === false) throw new HttpError(404, "Listing not found");
    if (expectedVersion !== undefined && listing.version !== expectedVersion) throw versionConflict("vehicle listing", expectedVersion, listing.version);
    const vehicle = await getActive<Vehicle>(tx, vehicles, orgId, listing.vehicleId);
    if (!vehicle) throw new HttpError(404, "Vehicle not found");
    const paymentMethod = (args.paymentMethod ?? "transfer") as PaymentMethod;
    if (!listing.customerSaleId) {
      if (!args.soldToCustomerId || typeof args.soldPrice !== "number") throw new HttpError(409, "Customer and sold price are required to invoice this listing");
      const buyer = await getActive<Customer>(tx, customers, orgId, String(args.soldToCustomerId));
      if (!buyer) throw new HttpError(404, "Customer not found");
      listing = await sellListing(tx, session, args, {
        listing, vehicle, customer: buyer, paymentMethod,
        soldPrice: roundMoney(args.soldPrice), soldAt: normalizeDate(args.soldAt ?? args.issueDate, businessToday(session)),
      });
    }
    const customer = listing.soldToCustomerPublicId ? await getActive<Customer>(tx, customers, orgId, listing.soldToCustomerPublicId) : null;
    const currency = await loadCurrency(tx, orgId);
    const soldPrice = Number(listing.soldPrice ?? 0);
    const sold = await recordedSaleLine(tx, orgId, listing.customerSalePublicId);
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "vehicle_sale_listing", sourcePublicId: listing.publicId,
      sourceSalePublicId: listing.customerSalePublicId ?? undefined,
      documentKind: saleDocumentKind(customer), language: args.language,
      issueDate: args.issueDate ?? listing.soldAt ?? undefined, dueDate: args.dueDate, currency, paymentMethod,
      customer,
      lineItems: [{
        ...sold.line, id: listing.publicId, description: vehicleHeadline(vehicle), quantity: 1, unit: "vehicle",
        unitPrice: soldPrice, notes: vehicle.vin ? `VIN: ${vehicle.vin}` : undefined,
      }],
      sourceMetadata: [
        { label: "Listing ID", value: listing.publicId },
        { label: "Vehicle", value: vehicleHeadline(vehicle) },
        ...(vehicle.vin ? [{ label: "VIN", value: vehicle.vin }] : []),
        ...(vehicle.licensePlate ? [{ label: "Plate", value: vehicle.licensePlate }] : []),
      ],
      notes: args.notes ?? listing.description ?? undefined, totalOverride: sold.amount,
      syncId: args.syncId, clientMutationId: args.clientMutationId,
    });
    return {
      result,
      entityKinds: ["invoices", "vehicleSalesListings", "vehicles", "customerSales", "customerSaleItems"],
      touchedSyncIds: [String(result.syncId ?? result.publicId), String(listing.syncId ?? listing.publicId)],
    };
  });
};

/** A rental's invoice: closes the rental first when it is not completed yet, then issues its document by the days rented. */
const createVehicleRentalInvoice: RpcHandler = async ({ pool, session, args }) => {
  const rentalNorm = safeNormalizePublicId(args.id);
  if (!rentalNorm) throw new HttpError(404, "Rental agreement not found");
  return runOrgMutation({ pool, ...mutation(session, "invoices.createVehicleRentalInvoice", args) }, async ({ tx, expectedVersion }) => {
    const orgId = session.organizationId;
    const active = await findActiveInvoiceBySource(tx, orgId, "vehicle_rental", rentalNorm);
    if (active) return issued(buildResponse(active));
    let rental = await getRental(tx, orgId, rentalNorm);
    if (!rental || rental.deletedAt != null || rental.isActive === false) throw new HttpError(404, "Rental agreement not found");
    if (expectedVersion !== undefined && rental.version !== expectedVersion) throw versionConflict("rental agreement", expectedVersion, rental.version);
    const vehicle = await getActive<Vehicle>(tx, vehicles, orgId, rental.vehicleId);
    if (!vehicle) throw new HttpError(404, "Vehicle not found");
    const customer = rental.customerPublicId ? await getActive<Customer>(tx, customers, orgId, rental.customerPublicId) : null;
    if (!customer) throw new HttpError(409, "Rental agreement must have a customer");
    const paymentMethod = (args.paymentMethod ?? "card") as PaymentMethod;
    if (!rental.customerSaleId) {
      if (!opt(args.actualReturnAt)) throw new HttpError(409, "Actual return date is required to invoice this rental");
      rental = await returnRental(tx, session, args, {
        rental, vehicle, customer, paymentMethod,
        actualReturnAt: String(args.actualReturnAt), returnMileage: args.returnMileage ?? undefined,
        finalAmount: args.finalAmount ?? undefined, damageNotes: args.damageNotes ?? undefined,
      });
    }
    const rentalDays = dayCount(rental.pickupAt, rental.actualReturnAt ?? rental.expectedReturnAt);
    const rented = await recordedSaleLine(tx, orgId, rental.customerSalePublicId);
    const currency = await loadCurrency(tx, orgId);
    const language = documentLanguage(args.language);
    const timeZone = sessionTimeZone(session);
    const returnedAt = rental.actualReturnAt ?? rental.expectedReturnAt;
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "vehicle_rental", sourcePublicId: rental.publicId,
      sourceSalePublicId: rental.customerSalePublicId ?? undefined,
      documentKind: saleDocumentKind(customer), language: args.language,
      issueDate: args.issueDate ?? normalizeDate(rental.actualReturnAt ?? undefined, businessToday(session)), dueDate: args.dueDate,
      currency, paymentMethod, customer,
      lineItems: [{
        ...rented.line, id: rental.publicId, description: `${documentText("Rental", language)} · ${vehicleHeadline(vehicle)}`,
        quantity: rentalDays, unit: "day",
        unitPrice: roundMoney(rented.line.unitPrice / rentalDays), notes: rental.damageNotes ?? undefined,
      }],
      sourceMetadata: [
        { label: "Rental ID", value: rental.publicId },
        { label: "Vehicle", value: vehicleHeadline(vehicle) },
        { label: "Rental period", value: `${documentDate(rental.pickupAt, language, timeZone)} – ${documentDate(returnedAt, language, timeZone)}` },
        ...(typeof rental.pickupMileage === "number" ? [{ label: "Pickup mileage", value: String(rental.pickupMileage) }] : []),
        ...(typeof rental.returnMileage === "number" ? [{ label: "Return mileage", value: String(rental.returnMileage) }] : []),
      ],
      notes: args.notes ?? rental.notes ?? undefined, totalOverride: rented.amount,
      syncId: args.syncId, clientMutationId: args.clientMutationId,
    });
    return {
      result,
      entityKinds: ["invoices", "rentalAgreements", "vehicles", "customerSales", "customerSaleItems", "vehicleCheckIns"],
      touchedSyncIds: [String(result.syncId ?? result.publicId), String(rental.syncId ?? rental.publicId)],
    };
  });
};

/**
 * A credit note that fully credits an issued document: a new document in the
 * credit note series referencing the original (relatedInvoicePublicId). One
 * active credit note per document; amounts mirror the original (the kind
 * conveys direction, so lines stay positive).
 */
const createCreditNote: RpcHandler = async ({ pool, session, args }) =>
  runOrgMutation({ pool, ...mutation(session, "invoices.createCreditNote", args) }, async ({ tx, expectedVersion }) => {
    const orgId = session.organizationId;
    const original = await getInvoiceByPublicId(tx, orgId, args.id);
    if (!original || original.deletedAt != null) throw new HttpError(404, "Invoice not found");
    if (expectedVersion !== undefined && original.version !== expectedVersion) {
      throw new RpcError({
        status: 409, code: "VERSION_CONFLICT", message: "The invoice changed since it was loaded.",
        details: { expectedVersion, currentVersion: original.version, tombstone: false },
      });
    }
    if (original.documentKind === "credit_note") throw new HttpError(409, "A credit note cannot be credited");
    if (original.documentKind === "delivery_note") throw new HttpError(409, "Delivery notes cannot be credited");
    if (original.cancelledAt != null) throw new HttpError(409, "Cancelled documents cannot be credited");
    if (original.documentNumber == null) throw new HttpError(409, "Issue the document before crediting it");
    const existing = await findActiveInvoiceBySource(tx, orgId, "invoice_credit", original.publicId);
    if (existing) return issued(buildResponse(existing));
    const language = (args.language as Language | undefined) ?? (original.language as Language);
    const lines = original.lineItems as LineSnapshot[];
    const originalTotals = original.totals as { grossAmount?: number };
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "invoice_credit",
      sourcePublicId: original.publicId,
      documentKind: "credit_note",
      relatedInvoicePublicId: original.publicId,
      customerSnapshotOverride: original.customerSnapshot,
      customer: null,
      language,
      issueDate: args.issueDate,
      currency: original.currency,
      paymentMethod: (original.paymentMethod as PaymentMethod | null) ?? undefined,
      lineItems: lines,
      sourceMetadata: [{
        label: "Credits document",
        value: original.documentNumber ?? original.publicId,
      }],
      notes: args.notes,
      totalOverride: Number(originalTotals?.grossAmount ?? calculateTotals(lines).grossAmount),
      syncId: args.syncId,
      clientMutationId: args.clientMutationId,
    });
    return issued(result);
  });

/**
 * A delivery note: a transport document in the delivery note series, issued
 * before goods move, from a customer sale. Lines carry quantities
 * only (no money). One active delivery note per sale. Transport data lives
 * in deliveryDetails; status lifecycle issued → in_transit → delivered.
 */
const createDeliveryNote: RpcHandler = async ({ pool, session, args }) => {
  const saleNorm = safeNormalizePublicId(args.id);
  if (!saleNorm) throw new HttpError(404, "Customer sale not found");
  return runOrgMutation({ pool, ...mutation(session, "invoices.createDeliveryNote", args) }, async ({ tx, expectedVersion }) => {
    const orgId = session.organizationId;
    const existing = await findActiveInvoiceBySource(tx, orgId, "customer_sale_delivery", saleNorm);
    if (existing) return issued(buildResponse(existing));
    const { sale, items, customer } = await loadSale(tx, orgId, saleNorm, expectedVersion);
    const currency = await loadCurrency(tx, orgId);
    const org = await loadBusinessProfile(tx, orgId);
    const lines: LineSnapshot[] = (items.length > 0
      ? items.map((item) => ({
          id: item.publicId,
          description: item.name ?? item.notes ?? "Line item",
          quantity: Math.max(1, Number(item.quantity ?? 1)),
          unit: item.unitLabel ?? "pcs",
        }))
      : [{ id: sale.publicId, description: `Customer sale ${sale.publicId}`, quantity: 1, unit: "pcs" }]
    ).map((line) => ({ ...line, unitPrice: 0, discountAmount: 0, vatRate: 0, netAmount: 0, vatAmount: 0, grossAmount: 0 }));
    const purpose = typeof args.purpose === "string" && DELIVERY_PURPOSES.has(args.purpose) ? args.purpose : "sale";
    const issuerStreet = [org.street, org.streetNumber].filter(Boolean).join(" ").trim();
    const defaultLoading = [issuerStreet, org.postalCode, org.city].filter(Boolean).join(", ");
    const defaultUnloading = [customer?.address, customer?.postalCode, customer?.city].filter(Boolean).join(", ");
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "customer_sale_delivery", sourcePublicId: sale.publicId, sourceSalePublicId: sale.publicId,
      documentKind: "delivery_note", language: args.language,
      issueDate: args.issueDate ?? sale.saleDate ?? undefined, currency, customer,
      lineItems: lines,
      sourceMetadata: [{ label: "Sale ID", value: sale.publicId }],
      notes: args.notes ?? undefined, totalOverride: 0,
      deliveryDetails: {
        vehiclePlate: opt(args.vehiclePlate) ?? null,
        loadingAddress: opt(args.loadingAddress) ?? defaultLoading ?? null,
        unloadingAddress: opt(args.unloadingAddress) ?? (defaultUnloading || null),
        purpose,
        dispatchDate: normalizeDate(args.dispatchDate ?? args.issueDate, businessToday(session)),
        dispatchTime: opt(args.dispatchTime) ?? null,
        status: "issued",
        deliveredAt: null,
      },
      syncId: args.syncId, clientMutationId: args.clientMutationId,
    });
    return issued(result);
  });
};

/** Issues a draft: numbers it in its kind's series and copies the issuer details onto it. An issued document comes back unchanged. */
const issueInvoice: RpcHandler = async ({ pool, session, args }) =>
  runOrgMutation({ pool, ...mutation(session, "invoices.issueInvoice", args) }, async ({ tx, expectedVersion }) => {
    const inv = await getInvoiceByPublicId(tx, session.organizationId, args.id);
    if (!inv || inv.deletedAt != null) throw new HttpError(404, "Invoice not found");
    if (inv.documentNumber != null) return issued(buildResponse(inv));
    if (inv.cancelledAt != null) throw new HttpError(409, "Cancelled documents cannot be issued");
    const fields = await issueFields(tx, session.organizationId, inv.documentKind as BusinessDocumentKind, inv.issueDate);
    return issued(buildResponse(await updateInvoice(tx, session, args, inv, expectedVersion, fields)));
  });

const updateDeliveryStatus: RpcHandler = async ({ pool, session, args }) =>
  runOrgMutation({ pool, ...mutation(session, "invoices.updateDeliveryStatus", args) }, async ({ tx, expectedVersion }) => {
    const inv = await getInvoiceByPublicId(tx, session.organizationId, args.id);
    if (!inv || inv.deletedAt != null) throw new HttpError(404, "Invoice not found");
    if (inv.documentKind !== "delivery_note") throw new HttpError(409, "Only delivery notes carry a delivery status");
    const current = (inv.deliveryDetails as Record<string, unknown>) ?? {};
    if (current.status === args.status) return issued(buildResponse(inv));
    const updated = await updateInvoice(tx, session, args, inv, expectedVersion, {
      deliveryDetails: { ...current, status: args.status, deliveredAt: args.status === "delivered" ? Date.now() : null },
    });
    return issued(buildResponse(updated));
  });

export const invoiceHandlers: Record<string, RpcHandler> = {
  "invoices.listInvoices": listInvoices,
  "invoices.getInvoice": getInvoice,
  "invoices.deleteInvoice": deleteInvoice,
  "invoices.updateInvoiceLanguage": updateInvoiceLanguage,
  "invoices.createCustomerSaleInvoice": createCustomerSaleInvoice,
  "invoices.createRepairOrderInvoice": createRepairOrderInvoice,
  "invoices.createVehicleSaleInvoice": createVehicleSaleInvoice,
  "invoices.createVehicleRentalInvoice": createVehicleRentalInvoice,
  "invoices.createCreditNote": createCreditNote,
  "invoices.createDeliveryNote": createDeliveryNote,
  "invoices.issueInvoice": issueInvoice,
  "invoices.updateDeliveryStatus": updateDeliveryStatus,
};

export const invoiceMutations = [
  "invoices.deleteInvoice",
  "invoices.updateInvoiceLanguage",
  "invoices.createCustomerSaleInvoice",
  "invoices.createRepairOrderInvoice",
  "invoices.createVehicleSaleInvoice",
  "invoices.createVehicleRentalInvoice",
  "invoices.createCreditNote",
  "invoices.createDeliveryNote",
  "invoices.issueInvoice",
  "invoices.updateDeliveryStatus",
];
