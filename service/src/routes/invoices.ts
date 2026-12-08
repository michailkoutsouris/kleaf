// Invoices on the business file (ADR-0002): documents issued from customer
// sales (invoices, retail receipts and delivery notes) and credit notes against
// them, and the invoices of repair orders, vehicle sales and rentals. Each
// document is a snapshot of its source, numbered in its series
// (invoice_sequences) in the same write transaction as its History entry; the
// series number is unique, and a source has one live document. Nothing is
// emailed: the window saves the PDF and opens a mailto draft.
import { and, eq, isNull } from "drizzle-orm";

import { documentTitle, saleDocumentKind, SOURCE_PAYMENT_METHOD, type BusinessDocumentKind } from "../../../src/shared/business-documents";
import { DOCUMENT_LANGUAGES, documentLanguage as resolveDocumentLanguage, documentWording, type DocumentLanguage } from "../../../src/shared/document-wording";
import type { LineTax } from "../../../src/shared/tax-engine";
import { isEnumValue } from "../../../src/shared/vocabulary";
import { DELIVERY_PURPOSES } from "../../../src/shared/vocabularies";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { allocatePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { RpcError } from "../lib/rpc-error";
import { buildCreateSyncFields } from "../lib/sync";
import { businessToday, sessionTimeZone } from "../../../src/shared/business-dates";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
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
import { roundMoney as roundCents } from "../../../src/shared/tax-engine";

export type Language = DocumentLanguage;
export type PaymentMethod = "cash" | "card" | "transfer" | "other";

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
  // vatRate adds up the taxed codes' rates (approximate for an applyOnTop group): the one rate a line shows; the accountant export reads the codes themselves.
  const vatRate = taxes.reduce((sum, tax) => sum + (tax.amount ? tax.rate : 0), 0);
  return {
    ...line, vatRate, taxGroupId: stored.taxGroupId, taxes,
    netAmount: Number(stored.netAmount), vatAmount: Number(stored.taxAmount ?? 0), grossAmount: Number(stored.lineTotal ?? 0),
  };
}

const roundMoney = (v: number) => (Number.isFinite(v) ? roundCents(v) : 0);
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

/** A document's fixed wording in its language, apart from the title (src/shared/document-wording.ts). */
export function documentLabels(language: Language) {
  const { labels, paymentMethods } = documentWording(language);
  return { ...labels, paymentMethods };
}

/** A document's wording: its title from the business file's document titles (the country preset's), the rest in its language. */
async function buildLabels(db: Db, language: Language, kind: BusinessDocumentKind) {
  const { titles } = await readDocumentSettings(db);
  return { ...documentLabels(language), title: documentTitle(titles, kind, language) };
}

/** A document's language: one of the document languages when asked for, otherwise Greek, as documents always were here. */
const documentLanguage = (value: unknown): Language => resolveDocumentLanguage(value, "el");

/** A source detail's label (in any document language) in `language`; one the wording doesn't know stays as it is. */
function translateSourceMetadataLabels(metadata: Array<{ label: string; value: string }> | undefined, language: Language) {
  if (!metadata?.length) return metadata;
  const keyOf = new Map<string, keyof ReturnType<typeof documentWording>["source"]>();
  for (const each of DOCUMENT_LANGUAGES) {
    for (const [key, label] of Object.entries(documentWording(each).source)) keyOf.set(label, key as never);
  }
  const target = documentWording(language).source;
  return metadata.map((i) => {
    const key = keyOf.get(i.label);
    return { ...i, label: key ? target[key] : i.label };
  });
}

/** A date as a document prints it, in its language (as formatInvoiceDate does on screen); a date-only value is that calendar day. */
function documentDate(value: string, language: Language, timeZone: string) {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  const zone = /^\d{4}-\d{2}-\d{2}$/.test(value) ? "UTC" : timeZone;
  return new Intl.DateTimeFormat(language, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: zone }).format(at);
}

/**
 * A document's totals: the sums of its lines. `extraDiscountAmount` is a
 * discount on the whole source (a repair order's own) that its lines already
 * carry, spread over them before tax (spreadDiscount): it only adds to the
 * discount shown.
 */
export function calculateTotals(lines: LineSnapshot[], a: { totalOverride?: number; extraDiscountAmount?: number } = {}) {
  const lineNet = roundMoney(lines.reduce((s, l) => s + l.netAmount, 0));
  const lineVat = roundMoney(lines.reduce((s, l) => s + l.vatAmount, 0));
  const lineGross = roundMoney(lines.reduce((s, l) => s + l.grossAmount, 0));
  const lineDiscount = roundMoney(lines.reduce((s, l) => s + l.discountAmount, 0));
  const extraDiscount = roundMoney(a.extraDiscountAmount ?? 0);
  const grossTotal = roundMoney(typeof a.totalOverride === "number" ? a.totalOverride : lineGross);
  return {
    netAmount: lineNet,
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

async function loadBusinessProfile(db: Db): Promise<IssuerDetails> {
  const [row] = await db.select().from(businessProfile).limit(1);
  return row ?? {};
}

/**
 * A document is issued in its source's currency (the business currency the
 * record was made in), else the business currency, so one must be chosen first.
 */
async function loadCurrency(db: Db, recorded?: string | null) {
  const currency = recorded ?? (await readBusinessCurrency(db));
  if (!currency) throw new HttpError(400, "Choose the business currency in Settings before issuing documents");
  return currency;
}

async function getInvoiceByPublicId(db: Db, pid: unknown): Promise<Invoice | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const [row] = await db.select().from(invoices).where(and(eq(invoices.publicId, norm))).limit(1);
  return row ?? null;
}

async function findActiveInvoiceBySource(db: Db, sourceType: string, sourcePublicId: string) {
  const rows = await db.select().from(invoices).where(
    and(eq(invoices.sourceType, sourceType), eq(invoices.sourcePublicId, sourcePublicId)),
  );
  return rows.filter((r) => r.deletedAt == null).sort((l, r) => Number(r.createdAt) - Number(l.createdAt))[0] ?? null;
}

/** A live customer sale with its live lines and live customer, or 404. */
async function loadSale(db: Db, salePublicId: string, expectedVersion: number | undefined) {
  const [sale] = await db.select().from(customerSales)
    .where(and(eq(customerSales.publicId, salePublicId))).limit(1);
  if (!sale || sale.deletedAt != null) throw new HttpError(404, "Customer sale not found");
  if (expectedVersion !== undefined && sale.version !== expectedVersion) {
    throw new RpcError({
      status: 409, code: "VERSION_CONFLICT", message: "The customer sale changed since it was loaded.",
      details: { expectedVersion, currentVersion: sale.version },
    });
  }
  const items = (await db.select().from(customerSaleItems)
    .where(and(eq(customerSaleItems.customerSaleId, sale.publicId))))
    .filter((item) => item.deletedAt == null);
  let customer: Customer | null = null;
  if (sale.customerId) {
    const [row] = await db.select().from(customers)
      .where(and(eq(customers.publicId, sale.customerId))).limit(1);
    customer = row && row.deletedAt == null ? row : null;
  }
  return { sale, items, customer };
}

/** The one line of the sale a vehicle sale or a rental recorded, with its taxes, and the sale's amount. */
async function recordedSaleLine(db: Db, salePublicId: string | null) {
  const { sale, items } = await loadSale(db, String(salePublicId), undefined);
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
  /** Any value; documentLanguage settles it. Source labels in any document language are written in it. */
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
async function requireIssuer(db: Db) {
  const profile = await loadBusinessProfile(db);
  const { hasTaxId, country, notice } = await readDocumentSettings(db);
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
async function issueFields(db: Db, kind: BusinessDocumentKind, issueDate: string) {
  const { profile, country, notice } = await requireIssuer(db);
  const issuer = buildIssuerSnapshot(profile, country);
  return { ...(await allocateDocumentNumber(db, kind, issueDate)), issuerSnapshot: issuer, notice };
}

async function insertInvoiceSnapshot(db: Db, args: BuildArgs) {
  const existing = await findActiveInvoiceBySource(db, args.sourceType, args.sourcePublicId);
  if (existing) return buildResponse(existing);

  const now = Date.now();
  const language = documentLanguage(args.language);
  const totals = {
    ...calculateTotals(args.lineItems, { totalOverride: args.totalOverride, extraDiscountAmount: args.extraDiscountAmount }),
    currency: args.currency,
  };
  const publicId = await allocatePublicId("invoices", async (c) => (await getInvoiceByPublicId(db, c)) != null);
  const issueDate = normalizeDate(args.issueDate, businessToday(args.session));
  // A draft shows the notice it would be issued with now; issuing takes it again.
  const issue = args.draft
    ? { issuerSnapshot: {}, notice: (await readDocumentSettings(db)).notice }
    : await issueFields(db, args.documentKind, issueDate);
  const labels = await buildLabels(db, language, args.documentKind);
  await db.insert(invoices).values({
    publicId,
    ...issue,
    createdAt: now,
    ...buildCreateSyncFields({ now }),
    sourceType: args.sourceType,
    sourcePublicId: args.sourcePublicId,
    sourceSalePublicId: args.sourceSalePublicId,
    documentKind: args.documentKind,
    relatedInvoicePublicId: args.relatedInvoicePublicId,
    language,
    issueDate,
    dueDate: opt(args.dueDate),
    currency: args.currency,
    paymentMethod: args.paymentMethod,
    customerSnapshot: args.customerSnapshotOverride ?? buildCustomerSnapshot(args.customer, documentWording(language).source.walkInCustomer),
    lineItems: args.lineItems,
    totals,
    labels,
    sourceMetadata: translateSourceMetadataLabels(args.sourceMetadata, language),
    notes: opt(args.notes),
    deliveryDetails: args.deliveryDetails,
  });
  const created = (await getInvoiceByPublicId(db, publicId))!;
  await logEntityActivity(
    { db, session: args.session, args: { clientMutationId: args.clientMutationId } },
    { action: "create", entityType: "invoice", before: null, after: created },
  );
  return buildResponse(created);
}

/** A document mutation's receipt: the document. */
const issued = (result: ReturnType<typeof buildResponse<Invoice>>) => ({
  result,
});

const mutation = (operationName: string, args: Record<string, any>) => ({
  operationName,
  clientMutationId: String(args.clientMutationId ?? ""),
  request: args,
  expectedVersion: args.expectedVersion,
  versionPolicy: "optional" as const,
});

/** A version-checked update of one live document, logged to History. */
async function updateInvoice(db: Db, session: LocalSession, args: Record<string, any>, inv: Invoice, expectedVersion: number | undefined, set: Partial<Invoice>) {
  const rows = await db.update(invoices).set({
    ...set,
    updatedAt: Date.now(),
    version: atomicVersionIncrement(invoices.version),
  }).where(and(
    eq(invoices.publicId, inv.publicId),
    eq(invoices.version, expectedVersion ?? inv.version),
    isNull(invoices.deletedAt),
  )).returning();
  const updated = await resolveConditionalWrite({
    updated: rows,
    expectedVersion: expectedVersion ?? inv.version,
    loadCurrent: () => getInvoiceByPublicId(db, inv.publicId),
    safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }),
  });
  await logEntityActivity({ db, session, args }, { action: "update", entityType: "invoice", before: inv, after: updated });
  return updated;
}

// ── handlers ────────────────────────────────────────────────────────────────

const listInvoices: RpcHandler = async ({ db, session }) => {
  const rows = await db.select().from(invoices);
  return rows
    .filter((r) => r.deletedAt == null)
    .sort((l, r) => (r.issueDate ?? "").localeCompare(l.issueDate ?? "") || Number(r.createdAt) - Number(l.createdAt))
    .map(buildResponse);
};

const getInvoice: RpcHandler = async ({ db, session, args }) => {
  const inv = await getInvoiceByPublicId(db, args.id);
  return inv && inv.deletedAt == null ? buildResponse(inv) : null;
};

const deleteInvoice: RpcHandler = async ({ pool, session, args }) =>
  runMutation({ pool, ...mutation("invoices.deleteInvoice", args) }, async ({ tx, expectedVersion }) => {
    const inv = await getInvoiceByPublicId(tx, args.id);
    if (!inv) throw new HttpError(404, "Invoice not found");
    const result = { success: true };
    if (inv.deletedAt != null) return { result};
    const now = Date.now();
    const rows = await tx.update(invoices).set({
      deletedAt: now,
      updatedAt: now,
      version: atomicVersionIncrement(invoices.version),
    }).where(and(
      eq(invoices.publicId, inv.publicId),
      eq(invoices.version, expectedVersion ?? inv.version),
      isNull(invoices.deletedAt),
    )).returning();
    await resolveConditionalWrite({
      updated: rows,
      expectedVersion: expectedVersion ?? inv.version,
      loadCurrent: () => getInvoiceByPublicId(tx, inv.publicId),
      safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }),
    });
    await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "invoice", before: inv, after: null });
    return { result};
  });

const updateInvoiceLanguage: RpcHandler = async ({ pool, session, args }) =>
  runMutation({ pool, ...mutation("invoices.updateInvoiceLanguage", args) }, async ({ tx, expectedVersion }) => {
    const inv = await getInvoiceByPublicId(tx, args.id);
    if (!inv || inv.deletedAt != null) throw new HttpError(404, "Invoice not found");
    const language = documentLanguage(args.language);
    const sourceMetadata = translateSourceMetadataLabels(inv.sourceMetadata as Array<{ label: string; value: string }> | undefined, language);
    const updated = await updateInvoice(tx, session, args, inv, expectedVersion, {
      language,
      labels: await buildLabels(tx, language, inv.documentKind as BusinessDocumentKind),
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
  return runMutation({ pool, ...mutation("invoices.createCustomerSaleInvoice", args) }, async ({ tx, expectedVersion }) => {
    const existing = await findActiveInvoiceBySource(tx, "customer_sale", saleNorm);
    if (existing) return issued(buildResponse(existing));
    const { sale, items, customer } = await loadSale(tx, saleNorm, expectedVersion);
    const currency = await loadCurrency(tx, sale.currency);
    const lines = saleDocumentLines(sale, items);
    const language = documentLanguage(args.language);
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "customer_sale", sourcePublicId: sale.publicId, sourceSalePublicId: sale.publicId,
      documentKind: (args.kind as "invoice" | "receipt" | undefined) ?? saleDocumentKind(customer), language,
      issueDate: args.issueDate ?? sale.saleDate ?? undefined, dueDate: args.dueDate,
      currency, paymentMethod: sale.paymentMethod as PaymentMethod | undefined,
      customer, lineItems: lines,
      sourceMetadata: [{ label: documentWording(language).source.saleId, value: sale.publicId }],
      notes: args.notes ?? sale.notes ?? undefined,
      totalOverride: Number(sale.amount ?? calculateTotals(lines).grossAmount),
      clientMutationId: args.clientMutationId,
    });
    return issued(result);
  });
};

// ── repair orders ──────────────────────────────────────────────────────────

/** A live repair order with its live lines, vehicle and customer, or 404. */
async function loadRepairOrderSource(db: Db, publicId: string) {
  const [ro] = await db.select().from(repairOrders)
    .where(and(eq(repairOrders.publicId, publicId))).limit(1);
  if (!ro || ro.deletedAt != null || ro.isActive === false) throw new HttpError(404, "Repair order not found");
  const items = await listLineItems(db, ro.publicId);
  const [vehicle] = await db.select().from(vehicles)
    .where(and(eq(vehicles.publicId, ro.vehicleId), isNull(vehicles.deletedAt))).limit(1);
  let customer: Customer | null = null;
  if (ro.customerId) {
    const [row] = await db.select().from(customers)
      .where(and(eq(customers.publicId, ro.customerId))).limit(1);
    customer = row && row.deletedAt == null ? row : null;
  }
  return { repairOrder: ro, vehicle: vehicle ?? null, customer, items };
}

function repairLine(item: RepairOrderItem, language: Language): LineSnapshot {
  const line = {
    id: item.publicId, description: item.description ?? item.notes ?? documentWording(language).source.repairWork,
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
  if (ro.status !== "completed") {
    await consumePartStock(db, { ro, now: Date.now(), stockMovements: args.stockMovements ?? undefined });
  }
  const salePublicId = await insertRepairOrderSale(db, {
    ro, customerPublicId: a.customer.publicId, saleDate: a.issueDate, paymentMethod: a.paymentMethod, items: a.items,
  });
  const rows = await db.update(repairOrders).set({
    status: "invoiced", closedAt: ro.closedAt ?? a.issueDate,
    customerSaleId: salePublicId, 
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
  return runMutation({ pool, ...mutation("invoices.createRepairOrderInvoice", args) }, async ({ tx, expectedVersion }) => {
    const active = await findActiveInvoiceBySource(tx, "vehicle_repair_order", roNorm);
    if (active) return issued(buildResponse(active));
    const source = await loadRepairOrderSource(tx, roNorm);
    if (expectedVersion !== undefined && source.repairOrder.version !== expectedVersion) {
      throw new RpcError({
        status: 409, code: "VERSION_CONFLICT", message: "The repair order changed since it was loaded.",
        details: { expectedVersion, currentVersion: source.repairOrder.version },
      });
    }
    if (!source.customer) throw new HttpError(409, "Repair order must have a customer to invoice");
    const currency = await loadCurrency(tx, source.repairOrder.currency);
    const paymentMethod = (args.paymentMethod ?? SOURCE_PAYMENT_METHOD.vehicle_repair_order) as PaymentMethod;
    const issueDate = normalizeDate(args.issueDate ?? source.repairOrder.closedAt ?? undefined, businessToday(session));
    const repairOrder = await ensureRepairOrderSale(tx, session, args, { ...source, customer: source.customer, paymentMethod, issueDate });
    const language = documentLanguage(args.language);
    const w = documentWording(language).source;
    const lines = source.items.map((item) => repairLine(item, language));
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "vehicle_repair_order", sourcePublicId: repairOrder.publicId,
      sourceSalePublicId: repairOrder.customerSaleId ?? undefined,
      documentKind: saleDocumentKind(source.customer),
      language, issueDate, dueDate: args.dueDate, currency, paymentMethod,
      customer: source.customer, lineItems: lines,
      sourceMetadata: [
        { label: w.repairOrderId, value: repairOrder.publicId },
        { label: w.vehicle, value: vehicleHeadline(source.vehicle) },
        ...(source.vehicle?.vin ? [{ label: w.vin, value: source.vehicle.vin }] : []),
        ...(source.vehicle?.licensePlate ? [{ label: w.plate, value: source.vehicle.licensePlate }] : []),
      ],
      notes: args.notes ?? repairOrder.notes ?? undefined,
      totalOverride: Number(repairOrder.totalAmount ?? calculateTotals(lines).grossAmount),
      extraDiscountAmount: Number(repairOrder.discountAmount ?? 0),
      clientMutationId: args.clientMutationId,
    });
    return {
      result,
    };
  });
};

// ── vehicle sales and rentals ──────────────────────────────────────────────

type Vehicle = typeof vehicles.$inferSelect;

const versionConflict = (what: string, expectedVersion: number, currentVersion: number) =>
  new RpcError({
    status: 409, code: "VERSION_CONFLICT", message: `The ${what} changed since it was loaded.`,
    details: { expectedVersion, currentVersion },
  });

/** A listing's invoice: sells the vehicle first when the listing is not sold yet, then issues its document. */
const createVehicleSaleInvoice: RpcHandler = async ({ pool, session, args }) => {
  const listingNorm = safeNormalizePublicId(args.id);
  if (!listingNorm) throw new HttpError(404, "Listing not found");
  return runMutation({ pool, ...mutation("invoices.createVehicleSaleInvoice", args) }, async ({ tx, expectedVersion }) => {
    const active = await findActiveInvoiceBySource(tx, "vehicle_sale_listing", listingNorm);
    if (active) return issued(buildResponse(active));
    let listing = await getListing(tx, listingNorm);
    if (!listing || listing.deletedAt != null || listing.isActive === false) throw new HttpError(404, "Listing not found");
    if (expectedVersion !== undefined && listing.version !== expectedVersion) throw versionConflict("vehicle listing", expectedVersion, listing.version);
    const vehicle = await getActive<Vehicle>(tx, vehicles, listing.vehicleId);
    if (!vehicle) throw new HttpError(404, "Vehicle not found");
    const paymentMethod = (args.paymentMethod ?? SOURCE_PAYMENT_METHOD.vehicle_sale_listing) as PaymentMethod;
    if (!listing.customerSaleId) {
      if (!args.soldToCustomerId || typeof args.soldPrice !== "number") throw new HttpError(409, "Customer and sold price are required to invoice this listing");
      const buyer = await getActive<Customer>(tx, customers, String(args.soldToCustomerId));
      if (!buyer) throw new HttpError(404, "Customer not found");
      listing = await sellListing(tx, session, args, {
        listing, vehicle, customer: buyer, paymentMethod,
        soldPrice: roundMoney(args.soldPrice), soldAt: normalizeDate(args.soldAt ?? args.issueDate, businessToday(session)),
      });
    }
    const customer = listing.soldToCustomerId ? await getActive<Customer>(tx, customers, listing.soldToCustomerId) : null;
    const currency = await loadCurrency(tx);
    const soldPrice = Number(listing.soldPrice ?? 0);
    const sold = await recordedSaleLine(tx, listing.customerSaleId);
    const language = documentLanguage(args.language);
    const w = documentWording(language).source;
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "vehicle_sale_listing", sourcePublicId: listing.publicId,
      sourceSalePublicId: listing.customerSaleId ?? undefined,
      documentKind: saleDocumentKind(customer), language,
      issueDate: args.issueDate ?? listing.soldAt ?? undefined, dueDate: args.dueDate, currency, paymentMethod,
      customer,
      lineItems: [{
        ...sold.line, id: listing.publicId, description: vehicleHeadline(vehicle), quantity: 1, unit: "vehicle",
        unitPrice: soldPrice, notes: vehicle.vin ? `VIN: ${vehicle.vin}` : undefined,
      }],
      sourceMetadata: [
        { label: w.listingId, value: listing.publicId },
        { label: w.vehicle, value: vehicleHeadline(vehicle) },
        ...(vehicle.vin ? [{ label: w.vin, value: vehicle.vin }] : []),
        ...(vehicle.licensePlate ? [{ label: w.plate, value: vehicle.licensePlate }] : []),
      ],
      notes: args.notes ?? listing.description ?? undefined, totalOverride: sold.amount,
      clientMutationId: args.clientMutationId,
    });
    return {
      result,
    };
  });
};

/** A rental's invoice: closes the rental first when it is not completed yet, then issues its document by the days rented. */
const createVehicleRentalInvoice: RpcHandler = async ({ pool, session, args }) => {
  const rentalNorm = safeNormalizePublicId(args.id);
  if (!rentalNorm) throw new HttpError(404, "Rental agreement not found");
  return runMutation({ pool, ...mutation("invoices.createVehicleRentalInvoice", args) }, async ({ tx, expectedVersion }) => {
    const active = await findActiveInvoiceBySource(tx, "vehicle_rental", rentalNorm);
    if (active) return issued(buildResponse(active));
    let rental = await getRental(tx, rentalNorm);
    if (!rental || rental.deletedAt != null || rental.isActive === false) throw new HttpError(404, "Rental agreement not found");
    if (expectedVersion !== undefined && rental.version !== expectedVersion) throw versionConflict("rental agreement", expectedVersion, rental.version);
    const vehicle = await getActive<Vehicle>(tx, vehicles, rental.vehicleId);
    if (!vehicle) throw new HttpError(404, "Vehicle not found");
    const customer = rental.customerId ? await getActive<Customer>(tx, customers, rental.customerId) : null;
    if (!customer) throw new HttpError(409, "Rental agreement must have a customer");
    const paymentMethod = (args.paymentMethod ?? SOURCE_PAYMENT_METHOD.vehicle_rental) as PaymentMethod;
    if (!rental.customerSaleId) {
      if (!opt(args.actualReturnAt)) throw new HttpError(409, "Actual return date is required to invoice this rental");
      rental = await returnRental(tx, session, args, {
        rental, vehicle, customer, paymentMethod,
        actualReturnAt: String(args.actualReturnAt), returnMileage: args.returnMileage ?? undefined,
        finalAmount: args.finalAmount ?? undefined, damageNotes: args.damageNotes ?? undefined,
      });
    }
    const rentalDays = dayCount(rental.pickupAt, rental.actualReturnAt ?? rental.expectedReturnAt);
    const rented = await recordedSaleLine(tx, rental.customerSaleId);
    const currency = await loadCurrency(tx, rental.currency);
    const language = documentLanguage(args.language);
    const w = documentWording(language).source;
    const timeZone = sessionTimeZone(session);
    const returnedAt = rental.actualReturnAt ?? rental.expectedReturnAt;
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "vehicle_rental", sourcePublicId: rental.publicId,
      sourceSalePublicId: rental.customerSaleId ?? undefined,
      documentKind: saleDocumentKind(customer), language,
      issueDate: args.issueDate ?? normalizeDate(rental.actualReturnAt ?? undefined, businessToday(session)), dueDate: args.dueDate,
      currency, paymentMethod, customer,
      lineItems: [{
        ...rented.line, id: rental.publicId, description: `${w.rental} · ${vehicleHeadline(vehicle)}`,
        quantity: rentalDays, unit: "day",
        unitPrice: roundMoney(rented.line.unitPrice / rentalDays), notes: rental.damageNotes ?? undefined,
      }],
      sourceMetadata: [
        { label: w.rentalId, value: rental.publicId },
        { label: w.vehicle, value: vehicleHeadline(vehicle) },
        { label: w.rentalPeriod, value: `${documentDate(rental.pickupAt, language, timeZone)} – ${documentDate(returnedAt, language, timeZone)}` },
        ...(typeof rental.pickupMileage === "number" ? [{ label: w.pickupMileage, value: String(rental.pickupMileage) }] : []),
        ...(typeof rental.returnMileage === "number" ? [{ label: w.returnMileage, value: String(rental.returnMileage) }] : []),
      ],
      notes: args.notes ?? rental.notes ?? undefined, totalOverride: rented.amount,
      clientMutationId: args.clientMutationId,
    });
    return {
      result,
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
  runMutation({ pool, ...mutation("invoices.createCreditNote", args) }, async ({ tx, expectedVersion }) => {
    const original = await getInvoiceByPublicId(tx, args.id);
    if (!original || original.deletedAt != null) throw new HttpError(404, "Invoice not found");
    if (expectedVersion !== undefined && original.version !== expectedVersion) {
      throw new RpcError({
        status: 409, code: "VERSION_CONFLICT", message: "The invoice changed since it was loaded.",
        details: { expectedVersion, currentVersion: original.version },
      });
    }
    if (original.documentKind === "credit_note") throw new HttpError(409, "A credit note cannot be credited");
    if (original.documentKind === "delivery_note") throw new HttpError(409, "Delivery notes cannot be credited");
    if (original.cancelledAt != null) throw new HttpError(409, "Cancelled documents cannot be credited");
    if (original.documentNumber == null) throw new HttpError(409, "Issue the document before crediting it");
    const existing = await findActiveInvoiceBySource(tx, "invoice_credit", original.publicId);
    if (existing) return issued(buildResponse(existing));
    const language = documentLanguage(args.language ?? original.language);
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
        label: documentWording(language).source.creditsDocument,
        value: original.documentNumber ?? original.publicId,
      }],
      notes: args.notes,
      totalOverride: Number(originalTotals?.grossAmount ?? calculateTotals(lines).grossAmount),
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
  return runMutation({ pool, ...mutation("invoices.createDeliveryNote", args) }, async ({ tx, expectedVersion }) => {
    const existing = await findActiveInvoiceBySource(tx, "customer_sale_delivery", saleNorm);
    if (existing) return issued(buildResponse(existing));
    const { sale, items, customer } = await loadSale(tx, saleNorm, expectedVersion);
    const currency = await loadCurrency(tx, sale.currency);
    const org = await loadBusinessProfile(tx);
    const lines: LineSnapshot[] = (items.length > 0
      ? items.map((item) => ({
          id: item.publicId,
          description: item.name ?? item.notes ?? "Line item",
          quantity: Math.max(1, Number(item.quantity ?? 1)),
          unit: item.unitLabel ?? "pcs",
        }))
      : [{ id: sale.publicId, description: `Customer sale ${sale.publicId}`, quantity: 1, unit: "pcs" }]
    ).map((line) => ({ ...line, unitPrice: 0, discountAmount: 0, vatRate: 0, netAmount: 0, vatAmount: 0, grossAmount: 0 }));
    const purpose = isEnumValue(DELIVERY_PURPOSES, args.purpose) ? args.purpose : "sale";
    const issuerStreet = [org.street, org.streetNumber].filter(Boolean).join(" ").trim();
    const defaultLoading = [issuerStreet, org.postalCode, org.city].filter(Boolean).join(", ");
    const defaultUnloading = [customer?.address, customer?.postalCode, customer?.city].filter(Boolean).join(", ");
    const language = documentLanguage(args.language);
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "customer_sale_delivery", sourcePublicId: sale.publicId, sourceSalePublicId: sale.publicId,
      documentKind: "delivery_note", language,
      issueDate: args.issueDate ?? sale.saleDate ?? undefined, currency, customer,
      lineItems: lines,
      sourceMetadata: [{ label: documentWording(language).source.saleId, value: sale.publicId }],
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
      clientMutationId: args.clientMutationId,
    });
    return issued(result);
  });
};

/** Issues a draft: numbers it in its kind's series and copies the issuer details onto it. An issued document comes back unchanged. */
const issueInvoice: RpcHandler = async ({ pool, session, args }) =>
  runMutation({ pool, ...mutation("invoices.issueInvoice", args) }, async ({ tx, expectedVersion }) => {
    const inv = await getInvoiceByPublicId(tx, args.id);
    if (!inv || inv.deletedAt != null) throw new HttpError(404, "Invoice not found");
    if (inv.documentNumber != null) return issued(buildResponse(inv));
    if (inv.cancelledAt != null) throw new HttpError(409, "Cancelled documents cannot be issued");
    const fields = await issueFields(tx, inv.documentKind as BusinessDocumentKind, inv.issueDate);
    return issued(buildResponse(await updateInvoice(tx, session, args, inv, expectedVersion, fields)));
  });

const updateDeliveryStatus: RpcHandler = async ({ pool, session, args }) =>
  runMutation({ pool, ...mutation("invoices.updateDeliveryStatus", args) }, async ({ tx, expectedVersion }) => {
    const inv = await getInvoiceByPublicId(tx, args.id);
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
