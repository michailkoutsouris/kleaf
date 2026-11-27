// Invoices on the business file (ADR-0002): documents issued from customer
// sales (invoices, retail receipts and delivery notes) and credit notes against
// them, and repair orders' invoices. Each document is a snapshot of its source,
// numbered in its series (invoice_sequences) in the same write transaction as
// its History entry; the series number is unique, and a source has one live
// document. The vehicle sale and rental invoices still run on Postgres
// (./invoicesPostgres.ts) until those modules move, and share the document
// plumbing below. Nothing is emailed: the window saves the PDF and opens a
// mailto draft.
import { and, eq, isNull, sql } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { allocatePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { RpcError } from "../lib/rpc-error";
import { buildCreateSyncFields } from "../lib/sync";
import { businessToday } from "../lib/zonedDateTime";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runOrgMutation } from "../local/mutations";
import {
  businessProfile,
  customers,
  customerSaleItems,
  customerSales,
  invoices,
  invoiceSequences,
  repairOrders,
  vehicles,
  type BusinessProfile,
  type Customer,
  type Invoice,
} from "../local/schema";
import { HttpError } from "../session";
import { consumePartStock, insertRepairOrderSale, listLineItems, type RepairOrder, type RepairOrderItem } from "./repairOrders";
import { readBusinessCurrency } from "./settings";
import type { LocalRpcHandler as RpcHandler, LocalSession } from "./types";

export type Language = "el" | "en";
export type DocumentKind =
  | "sales_invoice" | "retail_receipt" | "service_invoice"
  | "vehicle_sales_invoice" | "rental_invoice"
  | "apy" | "credit_note" | "delivery_note";
export type PaymentMethod = "cash" | "card" | "transfer" | "other";

// ── Greek document plumbing ─────────────────────────────────────────────────
// Every document kind belongs to a SERIES (σειρά) with its own unbroken
// sequential numbering, and maps to a myDATA document-type code (Α.1138/2020
// annex). Kinds that are legally the same document share a series/counter
// (e.g. a vehicle sale IS a Τιμολόγιο Πώλησης).
export const DOCUMENT_SERIES: Record<DocumentKind, string> = {
  sales_invoice: "TIM",
  vehicle_sales_invoice: "TIM",
  service_invoice: "TPY",
  rental_invoice: "TPY",
  retail_receipt: "ALP",
  apy: "APY",
  credit_note: "PT",
  delivery_note: "DA",
};

export const MYDATA_DOC_TYPES: Record<DocumentKind, string> = {
  sales_invoice: "1.1", // Τιμολόγιο Πώλησης
  vehicle_sales_invoice: "1.1",
  service_invoice: "2.1", // Τιμολόγιο Παροχής Υπηρεσιών
  rental_invoice: "2.1",
  retail_receipt: "11.1", // ΑΛΠ
  apy: "11.2", // ΑΠΥ
  credit_note: "5.1", // Συσχετιζόμενο Πιστωτικό — retail originals override to 11.4
  delivery_note: "9.3", // Δελτίο Αποστολής
};

// Transport purposes (myDATA movePurpose codes).
const DELIVERY_PURPOSES: Record<string, number> = {
  sale: 1,
  return: 5,
  storage: 6,
  internal_transfer: 8,
};

const RETAIL_KINDS = new Set<DocumentKind>(["retail_receipt", "apy"]);

/** myDATA code for a credit note, which depends on what it credits:
 *  5.1 (associated credit invoice) for B2B invoices, 11.4 (retail credit) for
 *  retail receipts/ΑΠΥ. */
const creditNoteMydataType = (creditedKind: DocumentKind): string =>
  RETAIL_KINDS.has(creditedKind) ? "11.4" : "5.1";

export interface LineSnapshot {
  id: string; description: string; quantity: number; unit: string;
  unitPrice: number; discountAmount: number; vatRate: number;
  netAmount: number; vatAmount: number; grossAmount: number; notes?: string;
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

export function buildIssuerSnapshot(org: IssuerDetails) {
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
    country: "GR",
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

export function buildLabels(language: Language, kind: DocumentKind) {
  const shared = language === "en"
    ? { invoiceNumber: "Document No.", issueDate: "Issue date", dueDate: "Due date", issuer: "Issuer", customer: "Customer", contactName: "Contact", taxId: "VAT / Tax ID", taxOffice: "Tax office", gemi: "GEMI", profession: "Profession", address: "Address", description: "Description", quantity: "Qty", unit: "Unit", unitPrice: "Unit price", discount: "Discount", vatRate: "VAT", net: "Net", vat: "VAT amount", gross: "Total", subtotal: "Net subtotal", totalVat: "VAT total", grandTotal: "Amount due", paymentMethod: "Payment method", notes: "Notes", sourceMetadata: "Source details", currency: "Currency" }
    : { invoiceNumber: "Αρ. παραστατικού", issueDate: "Ημερομηνία έκδοσης", dueDate: "Ημερομηνία λήξης", issuer: "Εκδότης", customer: "Πελάτης", contactName: "Επαφή", taxId: "ΑΦΜ", taxOffice: "ΔΟΥ", gemi: "ΓΕΜΗ", profession: "Επάγγελμα", address: "Διεύθυνση", description: "Περιγραφή", quantity: "Ποσ.", unit: "Μον.", unitPrice: "Τιμή μον.", discount: "Έκπτωση", vatRate: "ΦΠΑ", net: "Καθαρή αξία", vat: "Ποσό ΦΠΑ", gross: "Σύνολο", subtotal: "Καθαρή αξία", totalVat: "Σύνολο ΦΠΑ", grandTotal: "Πληρωτέο", paymentMethod: "Τρόπος πληρωμής", notes: "Σημειώσεις", sourceMetadata: "Στοιχεία πηγής", currency: "Νόμισμα" };
  const titles: Record<DocumentKind, string> = language === "en"
    ? { sales_invoice: "Sales Invoice", retail_receipt: "Retail Receipt", service_invoice: "Service Invoice", vehicle_sales_invoice: "Vehicle Sales Invoice", rental_invoice: "Rental Invoice", apy: "Service Receipt", credit_note: "Credit Note", delivery_note: "Delivery Note" }
    : { sales_invoice: "Τιμολόγιο Πώλησης", retail_receipt: "Απόδειξη Λιανικής", service_invoice: "Τιμολόγιο Παροχής Υπηρεσιών", vehicle_sales_invoice: "Τιμολόγιο Πώλησης Οχήματος", rental_invoice: "Τιμολόγιο Μίσθωσης", apy: "Απόδειξη Παροχής Υπηρεσιών", credit_note: "Πιστωτικό Τιμολόγιο", delivery_note: "Δελτίο Αποστολής" };
  const paymentMethods: Record<PaymentMethod, string> = language === "en"
    ? { cash: "Cash", card: "Card", transfer: "Bank transfer", other: "Other" }
    : { cash: "Μετρητά", card: "Κάρτα", transfer: "Τραπεζική μεταφορά", other: "Άλλο" };
  return { ...shared, title: titles[kind], paymentMethods };
}

function translateSourceMetadataLabels(metadata: Array<{ label: string; value: string }> | undefined, language: Language) {
  if (!metadata?.length) return metadata;
  const m: Record<string, { en: string; el: string }> = {
    "Sale ID": { en: "Sale ID", el: "Αρ. πώλησης" }, "Αρ. πώλησης": { en: "Sale ID", el: "Αρ. πώλησης" },
    "Repair order ID": { en: "Repair order ID", el: "Αρ. εντολής" }, "Αρ. εντολής": { en: "Repair order ID", el: "Αρ. εντολής" },
    "Listing ID": { en: "Listing ID", el: "Αρ. καταχώρισης" }, "Αρ. καταχώρισης": { en: "Listing ID", el: "Αρ. καταχώρισης" },
    "Rental ID": { en: "Rental ID", el: "Αρ. μίσθωσης" }, "Αρ. μίσθωσης": { en: "Rental ID", el: "Αρ. μίσθωσης" },
    Vehicle: { en: "Vehicle", el: "Όχημα" }, "Όχημα": { en: "Vehicle", el: "Όχημα" },
    Plate: { en: "Plate", el: "Πινακίδα" }, "Πινακίδα": { en: "Plate", el: "Πινακίδα" },
    "Rental period": { en: "Rental period", el: "Περίοδος μίσθωσης" }, "Περίοδος μίσθωσης": { en: "Rental period", el: "Περίοδος μίσθωσης" },
    "Pickup mileage": { en: "Pickup mileage", el: "Χλμ. παραλαβής" }, "Χλμ. παραλαβής": { en: "Pickup mileage", el: "Χλμ. παραλαβής" },
    "Return mileage": { en: "Return mileage", el: "Χλμ. επιστροφής" }, "Χλμ. επιστροφής": { en: "Return mileage", el: "Χλμ. επιστροφής" },
    VIN: { en: "VIN", el: "VIN" },
  };
  return metadata.map((i) => ({ ...i, label: m[i.label]?.[language] ?? i.label }));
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

const isBusinessCustomer = (c: Pick<Customer, "customerType" | "companyName"> | null): boolean =>
  c?.customerType === "business" || Boolean(c?.companyName);

/**
 * Greek document selection: the counterparty decides the document family.
 * Businesses get invoices (τιμολόγια — myDATA 1.1/2.1); individuals get retail
 * documents (ΑΛΠ 11.1 for goods, ΑΠΥ 11.2 for services).
 */
const documentKindForCustomer = (c: Customer | null): DocumentKind =>
  isBusinessCustomer(c) ? "sales_invoice" : "retail_receipt";

export const serviceKindForCustomer = (
  c: Pick<Customer, "customerType" | "companyName"> | null,
  businessKind: "service_invoice" | "rental_invoice",
): DocumentKind => (isBusinessCustomer(c) ? businessKind : "apy");

export const goodsKindForCustomer = (
  c: Pick<Customer, "customerType" | "companyName"> | null,
  businessKind: "sales_invoice" | "vehicle_sales_invoice",
): DocumentKind => (isBusinessCustomer(c) ? businessKind : "retail_receipt");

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

// ── issuing a document ─────────────────────────────────────────────────────

interface BuildArgs {
  session: LocalSession;
  org: IssuerDetails;
  sourceType: string;
  sourcePublicId: string;
  sourceSalePublicId?: string;
  documentKind: DocumentKind;
  language?: Language;
  issueDate?: string;
  dueDate?: string;
  currency: string;
  paymentMethod?: PaymentMethod;
  customer: Customer | null;
  customerFallbackName?: string;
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
  /** Credit notes: 11.4 for retail originals (default comes from the kind map). */
  mydataDocTypeOverride?: string;
  /** Credit notes crediting retail docs: "Πιστωτικό Λιανικής" title override. */
  titleOverride?: string;
  /** Credit notes copy the ORIGINAL document's customer snapshot verbatim
   *  (snapshot semantics — the counterparty as invoiced, not as edited since). */
  customerSnapshotOverride?: unknown;
  /** Delivery notes: transport data (plate, addresses, purpose, dispatch). */
  deliveryDetails?: unknown;
}

/** The series' next document number, allocated in one statement. */
async function allocateDocumentNumber(db: Db, organizationId: string, series: string) {
  const now = Date.now();
  const [row] = await db
    .insert(invoiceSequences)
    .values({ organizationId, series, lastNumber: 1, createdAt: now })
    .onConflictDoUpdate({
      target: [invoiceSequences.organizationId, invoiceSequences.series],
      set: { lastNumber: sql`${invoiceSequences.lastNumber} + 1`, updatedAt: now },
    })
    .returning({ lastNumber: invoiceSequences.lastNumber });
  const sequenceNumber = Number(row!.lastNumber);
  return { series, sequenceNumber, documentNumber: `${series}-${String(sequenceNumber).padStart(5, "0")}` };
}

async function insertInvoiceSnapshot(db: Db, args: BuildArgs) {
  const orgId = args.session.organizationId;
  const existing = await findActiveInvoiceBySource(db, orgId, args.sourceType, args.sourcePublicId);
  if (existing) return buildResponse(existing);

  const now = Date.now();
  const language = args.language ?? "el";
  const totals = {
    ...calculateTotals(args.lineItems, { totalOverride: args.totalOverride, extraDiscountAmount: args.extraDiscountAmount }),
    currency: args.currency,
  };
  const publicId = await allocatePublicId("invoices", async (c) => (await getInvoiceByPublicId(db, orgId, c)) != null);
  const numbering = await allocateDocumentNumber(db, orgId, DOCUMENT_SERIES[args.documentKind]);
  const labels = buildLabels(language, args.documentKind);
  if (args.titleOverride) labels.title = args.titleOverride;
  await db.insert(invoices).values({
    organizationId: orgId,
    publicId,
    series: numbering.series,
    sequenceNumber: numbering.sequenceNumber,
    documentNumber: numbering.documentNumber,
    createdAt: now,
    ...buildCreateSyncFields({ now, syncId: args.syncId }),
    sourceType: args.sourceType,
    sourcePublicId: args.sourcePublicId,
    sourceSalePublicId: args.sourceSalePublicId,
    documentKind: args.documentKind,
    mydataDocType: args.mydataDocTypeOverride ?? MYDATA_DOC_TYPES[args.documentKind],
    relatedInvoicePublicId: args.relatedInvoicePublicId,
    template: "vercel_light",
    language,
    issueDate: normalizeDate(args.issueDate, businessToday(args.session)),
    dueDate: opt(args.dueDate),
    currency: args.currency,
    paymentMethod: args.paymentMethod,
    issuerSnapshot: buildIssuerSnapshot(args.org),
    customerSnapshot: args.customerSnapshotOverride ?? buildCustomerSnapshot(args.customer, args.customerFallbackName),
    lineItems: args.lineItems,
    totals,
    labels,
    sourceMetadata: args.sourceMetadata,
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
    // A document registered with ΑΑΔΕ can't just vanish from the books — cancel
    // it at myDATA first, then remove.
    if (inv.mydataMark && inv.mydataStatus === "submitted") {
      throw new HttpError(409, "This document is registered with myDATA — cancel the transmission first");
    }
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
      safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, mydataStatus: record.mydataStatus, deletedAt: record.deletedAt }),
    });
    await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "invoice", before: inv, after: null });
    return { result, entityKinds: ["invoices"], touchedSyncIds: [String(inv.syncId ?? inv.publicId)] };
  });

const updateInvoiceLanguage: RpcHandler = async ({ pool, session, args }) =>
  runOrgMutation({ pool, ...mutation(session, "invoices.updateInvoiceLanguage", args) }, async ({ tx, expectedVersion }) => {
    const inv = await getInvoiceByPublicId(tx, session.organizationId, args.id);
    if (!inv || inv.deletedAt != null) throw new HttpError(404, "Invoice not found");
    const language = args.language as Language;
    const sourceMetadata = translateSourceMetadataLabels(inv.sourceMetadata as Array<{ label: string; value: string }> | undefined, language);
    const updated = await updateInvoice(tx, session, args, inv, expectedVersion, {
      language,
      labels: buildLabels(language, inv.documentKind as DocumentKind),
      ...(sourceMetadata ? { sourceMetadata } : {}),
    });
    return issued(buildResponse(updated));
  });

const createCustomerSaleInvoice: RpcHandler = async ({ pool, session, args }) => {
  const saleNorm = safeNormalizePublicId(args.id);
  if (!saleNorm) throw new HttpError(404, "Customer sale not found");
  return runOrgMutation({ pool, ...mutation(session, "invoices.createCustomerSaleInvoice", args) }, async ({ tx, expectedVersion }) => {
    const orgId = session.organizationId;
    const existing = await findActiveInvoiceBySource(tx, orgId, "customer_sale", saleNorm);
    if (existing) return issued(buildResponse(existing));
    const { sale, items, customer } = await loadSale(tx, orgId, saleNorm, expectedVersion);
    const currency = await loadCurrency(tx, orgId);
    const lines = items.length > 0
      ? items.map((item) => {
          const line = lineFromGross({
            id: item.publicId, description: item.name ?? item.notes ?? "Line item",
            quantity: Number(item.quantity ?? 1), unit: item.unitLabel ?? "pcs",
            unitPrice: Number(item.unitPrice ?? 0), discountAmount: Number(item.discountAmount ?? 0),
            vatRate: Number(item.vatRate ?? 0), grossAmount: Number(item.lineTotal ?? 0), notes: item.notes ?? undefined,
          });
          // Tax-group lines (#43) save their net and tax instead of a vatRate.
          if (item.netAmount == null) return line;
          const taxes = (item.taxes as Array<{ rate: number; amount: number }> | null) ?? [];
          // shortcut: the shown rate adds up the taxed codes' rates, approximate for applyOnTop groups; #45 moves invoices onto the engine.
          const vatRate = taxes.reduce((sum, tax) => sum + (tax.amount ? tax.rate : 0), 0);
          return { ...line, vatRate, netAmount: Number(item.netAmount), vatAmount: Number(item.taxAmount ?? 0) };
        })
      : [lineFromGross({ id: sale.publicId, description: `Customer sale ${sale.publicId}`, grossAmount: Number(sale.amount ?? 0) })];
    const result = await insertInvoiceSnapshot(tx, {
      session, org: await loadBusinessProfile(tx, orgId),
      sourceType: "customer_sale", sourcePublicId: sale.publicId, sourceSalePublicId: sale.publicId,
      documentKind: documentKindForCustomer(customer), language: args.language,
      issueDate: args.issueDate ?? sale.saleDate ?? undefined, dueDate: args.dueDate,
      currency, paymentMethod: sale.paymentMethod as PaymentMethod | undefined,
      customer, customerFallbackName: "Walk-in customer", lineItems: lines,
      sourceMetadata: [{ label: args.language === "en" ? "Sale ID" : "Αρ. πώλησης", value: sale.publicId }],
      notes: args.notes ?? sale.notes ?? undefined,
      totalOverride: Number(sale.amount ?? calculateTotals(lines).grossAmount),
      syncId: args.syncId, clientMutationId: args.clientMutationId,
    });
    return issued(result);
  });
};

// ── repair orders ──────────────────────────────────────────────────────────

const vehicleHeadline = (v: { make: string; model: string; year: number | null } | null | undefined) =>
  v ? [v.make, v.model, v.year ? String(v.year) : ""].filter(Boolean).join(" ") : "Vehicle";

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

const repairLine = (item: RepairOrderItem) => lineFromNet({
  id: item.publicId, description: item.description ?? item.notes ?? "Repair work",
  quantity: Number(item.quantity ?? 1), unit: item.lineType === "labor" ? "h" : "pcs",
  unitPrice: Number(item.unitPrice ?? 0), discountAmount: Number(item.discountAmount ?? 0),
  vatRate: Number(item.vatRate ?? 0), netAmount: Number(item.lineTotal ?? 0), notes: item.notes,
});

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
  const lines = a.items.map(repairLine);
  const totalAmount = roundMoney(Number(ro.totalAmount ?? calculateTotals(lines).grossAmount));
  const salePublicId = await insertRepairOrderSale(db, {
    orgId, ro, customerPublicId: a.customer.publicId, saleDate: a.issueDate, paymentMethod: a.paymentMethod, amount: totalAmount,
    lines: lines.map((line) => ({
      productServicePublicId: a.items.find((item) => item.publicId === line.id)?.productServicePublicId ?? null,
      quantity: line.quantity,
      unitPrice: line.quantity > 0 ? roundMoney(line.grossAmount / line.quantity) : 0,
      discountAmount: 0,
      lineTotal: line.grossAmount,
      vatRate: line.vatRate,
      notes: line.notes ?? null,
      name: line.description,
      unitLabel: line.unit,
    })),
  });
  const rows = await db.update(repairOrders).set({
    status: "invoiced", closedAt: ro.closedAt ?? a.issueDate,
    customerSaleId: salePublicId, customerSalePublicId: salePublicId, totalAmount,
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
    const en = args.language === "en";
    const lines = source.items.map(repairLine);
    const result = await insertInvoiceSnapshot(tx, {
      session, org: await loadBusinessProfile(tx, orgId),
      sourceType: "vehicle_repair_order", sourcePublicId: repairOrder.publicId,
      sourceSalePublicId: repairOrder.customerSalePublicId ?? undefined,
      documentKind: serviceKindForCustomer(source.customer, "service_invoice"),
      language: args.language, issueDate, dueDate: args.dueDate, currency, paymentMethod,
      customer: source.customer, lineItems: lines,
      sourceMetadata: [
        { label: en ? "Repair order ID" : "Αρ. εντολής", value: repairOrder.publicId },
        { label: en ? "Vehicle" : "Όχημα", value: vehicleHeadline(source.vehicle) },
        ...(source.vehicle?.vin ? [{ label: "VIN", value: source.vehicle.vin }] : []),
        ...(source.vehicle?.licensePlate ? [{ label: en ? "Plate" : "Πινακίδα", value: source.vehicle.licensePlate }] : []),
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

/**
 * Πιστωτικό τιμολόγιο — a credit note that fully credits an issued document.
 * A new numbered document in the ΠΤ series referencing the original
 * (relatedInvoicePublicId). One active credit note per document; amounts
 * mirror the original (the document type conveys direction — lines stay positive).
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
    const existing = await findActiveInvoiceBySource(tx, orgId, "invoice_credit", original.publicId);
    if (existing) return issued(buildResponse(existing));
    const language = (args.language as Language | undefined) ?? (original.language as Language);
    const creditedKind = original.documentKind as DocumentKind;
    const lines = original.lineItems as LineSnapshot[];
    const originalTotals = original.totals as { grossAmount?: number };
    const result = await insertInvoiceSnapshot(tx, {
      session, org: await loadBusinessProfile(tx, orgId),
      sourceType: "invoice_credit",
      sourcePublicId: original.publicId,
      documentKind: "credit_note",
      mydataDocTypeOverride: creditNoteMydataType(creditedKind),
      titleOverride: RETAIL_KINDS.has(creditedKind) ? (language === "en" ? "Retail Credit Note" : "Πιστωτικό Λιανικής") : undefined,
      relatedInvoicePublicId: original.publicId,
      customerSnapshotOverride: original.customerSnapshot,
      customer: null,
      language,
      issueDate: args.issueDate,
      currency: original.currency,
      paymentMethod: (original.paymentMethod as PaymentMethod | null) ?? undefined,
      lineItems: lines,
      sourceMetadata: [{
        label: language === "en" ? "Credits document" : "Πιστώνει παραστατικό",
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
 * Δελτίο Αποστολής — a numbered transport document (DA series, myDATA 9.3)
 * issued BEFORE goods move, from a customer sale. Lines carry quantities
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
    const purpose = typeof args.purpose === "string" && args.purpose in DELIVERY_PURPOSES ? args.purpose : "sale";
    const issuerStreet = [org.street, org.streetNumber].filter(Boolean).join(" ").trim();
    const defaultLoading = [issuerStreet, org.postalCode, org.city].filter(Boolean).join(", ");
    const defaultUnloading = [customer?.address, customer?.postalCode, customer?.city].filter(Boolean).join(", ");
    const result = await insertInvoiceSnapshot(tx, {
      session, org,
      sourceType: "customer_sale_delivery", sourcePublicId: sale.publicId, sourceSalePublicId: sale.publicId,
      documentKind: "delivery_note", language: args.language,
      issueDate: args.issueDate ?? sale.saleDate ?? undefined, currency, customer,
      customerFallbackName: "Walk-in customer", lineItems: lines,
      sourceMetadata: [{ label: args.language === "en" ? "Sale ID" : "Αρ. πώλησης", value: sale.publicId }],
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
  "invoices.createCreditNote": createCreditNote,
  "invoices.createDeliveryNote": createDeliveryNote,
  "invoices.updateDeliveryStatus": updateDeliveryStatus,
};

export const invoiceMutations = [
  "invoices.deleteInvoice",
  "invoices.updateInvoiceLanguage",
  "invoices.createCustomerSaleInvoice",
  "invoices.createRepairOrderInvoice",
  "invoices.createCreditNote",
  "invoices.createDeliveryNote",
  "invoices.updateDeliveryStatus",
];
