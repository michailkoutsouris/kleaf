import { sql, and, eq, isNull } from "drizzle-orm";
import { createPool, getDb, type Db } from "../db/client";
import {
  businessProfile,
  customers,
  customerSaleItems,
  customerSales,
  invoices,
  rentalAgreements,
  repairOrderItems,
  repairOrders,
  settings,
  vehicles,
  vehicleSalesListings,
  invoiceSequences,
} from "../db/schema";
import { consumePartStock } from "./repairOrders";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import {
  beginExternalEffect,
  confirmExternalEffect,
  externalErrorCode,
  externalOutcomeUnknown,
  failExternalEffect,
  markExternalEffectUnknown,
} from "../lib/external-effect";
import { enqueueExternalIntent } from "../lib/external-intents";
import { RpcError } from "../lib/rpc-error";
import { businessToday } from "../lib/zonedDateTime";
import {
  emailConfigured,
  ResendRejectedError,
  sendMail,
} from "../lib/email";
import { HttpError } from "../session";
import type { OrgSession } from "../session";
import type { Env } from "../types";
import type { RpcHandler } from "./types";

type Invoice = typeof invoices.$inferSelect;
type Customer = typeof customers.$inferSelect;

type Language = "el" | "en";
type DocumentKind =
  | "sales_invoice" | "retail_receipt" | "service_invoice"
  | "vehicle_sales_invoice" | "rental_invoice"
  | "apy" | "credit_note" | "delivery_note";
type PaymentMethod = "cash" | "card" | "transfer" | "other";

// ── Greek document plumbing ─────────────────────────────────────────────────
// Every document kind belongs to a SERIES (σειρά) with its own unbroken
// sequential numbering, and maps to a myDATA document-type code (Α.1138/2020
// annex). Kinds that are legally the same document share a series/counter
// (e.g. a vehicle sale IS a Τιμολόγιο Πώλησης).
const DOCUMENT_SERIES: Record<DocumentKind, string> = {
  sales_invoice: "TIM",
  vehicle_sales_invoice: "TIM",
  service_invoice: "TPY",
  rental_invoice: "TPY",
  retail_receipt: "ALP",
  apy: "APY",
  credit_note: "PT",
  delivery_note: "DA",
};

const MYDATA_DOC_TYPES: Record<DocumentKind, string> = {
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

interface LineSnapshot {
  id: string; description: string; quantity: number; unit: string;
  unitPrice: number; discountAmount: number; vatRate: number;
  netAmount: number; vatAmount: number; grossAmount: number; notes?: string;
}

const roundMoney = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
const opt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
/** A given date ("YYYY-MM-DD", or the date part of a date and time), else `today` in the business time zone. */
const normalizeDate = (v: string | undefined, today: string) => { const n = opt(v); return n ? n.split("T")[0] || n : today; };
const normalizeCurrency = (v?: string) => opt(v)?.toUpperCase() || "EUR";

function buildResponse(row: Invoice) {
  return { ...row, id: row.publicId };
}

/** The business profile's issuer details; empty when the owner has not saved one. */
type IssuerDetails = Partial<typeof businessProfile.$inferSelect>;

function buildIssuerSnapshot(org: IssuerDetails) {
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

function buildCustomerSnapshot(customer: Customer | null, fallbackName?: string) {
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

function buildLabels(language: Language, kind: DocumentKind) {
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

function calculateTotals(lines: LineSnapshot[], a: { totalOverride?: number; extraDiscountAmount?: number } = {}) {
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

function lineFromGross(a: { id: string; description: string; quantity?: number; unit?: string; unitPrice?: number; discountAmount?: number; vatRate?: number; grossAmount?: number; notes?: string }): LineSnapshot {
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

type Vehicle = typeof vehicles.$inferSelect;
type RepairOrder = typeof repairOrders.$inferSelect;
type RepairOrderItem = typeof repairOrderItems.$inferSelect;
type Listing = typeof vehicleSalesListings.$inferSelect;
type Rental = typeof rentalAgreements.$inferSelect;
type PM = PaymentMethod;

function vehicleHeadline(v: Vehicle | null | undefined) {
  if (!v) return "Vehicle";
  return [v.make, v.model, v.year ? String(v.year) : ""].filter(Boolean).join(" ");
}

function dayCount(pickup: string, expectedReturn: string) {
  const start = new Date(pickup).getTime();
  const end = new Date(expectedReturn).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
  return Math.max(1, Math.ceil((end - start) / (24 * 60 * 60 * 1000)));
}

function lineFromNet(a: { id: string; description: string; quantity?: number; unit?: string; unitPrice?: number; discountAmount?: number; vatRate?: number; netAmount?: number; notes?: string | null }): LineSnapshot {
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function allocId(db: Db, table: any, name: any, orgId: string) {
  return allocatePublicId(name, (c) =>
    db.select({ id: table.id }).from(table).where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0));
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function rowByPublicId<T>(db: Db, table: any, orgId: string, pid: string): Promise<T | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(table).where(and(eq(table.organizationId, orgId), eq(table.publicId, norm))).limit(1);
  return (rows[0] as T) ?? null;
}
async function activeCustomer(db: Db, orgId: string, pid: string): Promise<Customer | null> {
  const c = await rowByPublicId<Customer>(db, customers, orgId, pid);
  return c && c.deletedAt == null ? c : null;
}
async function activeVehicle(db: Db, orgId: string, pid: string): Promise<Vehicle | null> {
  const v = await rowByPublicId<Vehicle>(db, vehicles, orgId, pid);
  return v && v.deletedAt == null ? v : null;
}

async function loadRepairOrderSource(db: Db, orgId: string, pid: string) {
  const ro = await rowByPublicId<RepairOrder>(db, repairOrders, orgId, pid);
  if (!ro || ro.deletedAt != null || ro.isActive === false) throw new HttpError(404, "Repair order not found");
  const items = (await db.select().from(repairOrderItems).where(and(
    eq(repairOrderItems.organizationId, orgId),
    eq(repairOrderItems.repairOrderId, ro.publicId),
  )))
    .filter((i) => i.deletedAt == null);
  const vehicle = ro.vehicleId ? await activeVehicle(db, orgId, ro.vehicleId) : null;
  const customer = ro.customerPublicId ? await activeCustomer(db, orgId, ro.customerPublicId) : null;
  return { repairOrder: ro, vehicle, customer, items };
}

async function loadListingSource(db: Db, orgId: string, pid: string) {
  const listing = await rowByPublicId<Listing>(db, vehicleSalesListings, orgId, pid);
  if (!listing || listing.deletedAt != null || listing.isActive === false) throw new HttpError(404, "Listing not found");
  const vehicle = listing.vehicleId ? await activeVehicle(db, orgId, listing.vehicleId) : null;
  const customer = listing.soldToCustomerPublicId ? await activeCustomer(db, orgId, listing.soldToCustomerPublicId) : null;
  return { listing, vehicle, customer };
}

async function loadRentalSource(db: Db, orgId: string, pid: string) {
  const rental = await rowByPublicId<Rental>(db, rentalAgreements, orgId, pid);
  if (!rental || rental.deletedAt != null || rental.isActive === false) throw new HttpError(404, "Rental agreement not found");
  const vehicle = rental.vehicleId ? await activeVehicle(db, orgId, rental.vehicleId) : null;
  const customer = rental.customerPublicId ? await activeCustomer(db, orgId, rental.customerPublicId) : null;
  return { rental, vehicle, customer };
}

async function ensureRepairOrderSale(db: Db, a: {
  orgId: string; userId: string; repairOrder: RepairOrder; items: RepairOrderItem[]; customer: Customer;
  paymentMethod: PM; issueDate: string; today: string; customerSaleId?: string;
  customerSaleItems?: Array<{ repairOrderItemId: string; itemId: string }>;
  stockMovements?: Array<{ repairOrderItemId: string; movementId: string }>;
}): Promise<RepairOrder> {
  if (a.repairOrder.status === "invoiced" && a.repairOrder.customerSaleId) return a.repairOrder;
  const now = Date.now();
  if (a.repairOrder.status !== "completed") {
    await consumePartStock(db, { organizationId: a.orgId, userId: a.userId, ro: a.repairOrder, now, stockMovements: a.stockMovements });
  }
  const lines = a.items.map((item) => lineFromNet({
    id: item.publicId, description: item.description ?? item.notes ?? "Repair work",
    quantity: Number(item.quantity ?? 1), unit: item.lineType === "labor" ? "h" : "pcs",
    unitPrice: Number(item.unitPrice ?? 0), discountAmount: Number(item.discountAmount ?? 0),
    vatRate: Number(item.vatRate ?? 0), netAmount: Number(item.lineTotal ?? 0), notes: item.notes,
  }));
  const totalAmount = roundMoney(Number(a.repairOrder.totalAmount ?? calculateTotals(lines).grossAmount));
  const salePublicId = a.customerSaleId ? normalizePublicId(a.customerSaleId) : await allocId(db, customerSales, "customerSales", a.orgId);
  const existingSale = await rowByPublicId<typeof customerSales.$inferSelect>(db, customerSales, a.orgId, salePublicId);
  if (existingSale && existingSale.deletedAt != null) throw new HttpError(409, "Customer sale ID collision");
  if (!existingSale) {
    await db.insert(customerSales).values({
      organizationId: a.orgId, publicId: salePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId: a.userId }),
      customerId: a.customer.publicId, customerPublicId: a.customer.publicId, saleDate: normalizeDate(a.issueDate, a.today),
      amount: totalAmount, paymentMethod: a.paymentMethod, notes: `Repair order ${a.repairOrder.publicId}`,
    });
  }
  const saleId = salePublicId;
  const saleItemMap = new Map((a.customerSaleItems ?? []).map((it) => [normalizePublicId(it.repairOrderItemId), normalizePublicId(it.itemId)]));
  for (const [index, line] of lines.entries()) {
    const repairItemId = a.items[index]?.publicId;
    const requested = repairItemId ? saleItemMap.get(repairItemId) : undefined;
    const linePublicId = requested ?? await allocId(db, customerSaleItems, "customerSaleItems", a.orgId);
    const existingItem = await rowByPublicId<typeof customerSaleItems.$inferSelect>(db, customerSaleItems, a.orgId, linePublicId);
    if (existingItem) {
      if (existingItem.deletedAt != null || existingItem.customerSaleId !== saleId) throw new HttpError(409, "Customer sale item ID collision");
      continue;
    }
    const unitGross = line.quantity > 0 ? roundMoney(line.grossAmount / line.quantity) : 0;
    await db.insert(customerSaleItems).values({
      organizationId: a.orgId, publicId: linePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId: a.userId }),
      customerSaleId: saleId, quantity: line.quantity, unitPrice: unitGross, discountAmount: 0,
      lineTotal: line.grossAmount, vatRate: line.vatRate, notes: line.notes, name: line.description, unitLabel: line.unit,
    });
  }
  const repairRows = await db.update(repairOrders).set({
    status: "invoiced", closedAt: a.repairOrder.closedAt ?? normalizeDate(a.issueDate, a.today),
    customerSaleId: saleId, customerSalePublicId: salePublicId, totalAmount,
    updatedAt: now,
    updatedByUserId: a.userId,
    version: atomicVersionIncrement(repairOrders.version),
  }).where(and(
    eq(repairOrders.organizationId, a.orgId),
    eq(repairOrders.publicId, a.repairOrder.publicId),
    eq(repairOrders.version, a.repairOrder.version),
    isNull(repairOrders.deletedAt),
  )).returning();
  return resolveConditionalWrite({
    updated: repairRows,
    expectedVersion: a.repairOrder.version,
    loadCurrent: () => rowByPublicId<RepairOrder>(db, repairOrders, a.orgId, a.repairOrder.publicId),
    safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }),
  });
}

async function ensureListingSale(db: Db, a: {
  orgId: string; userId: string; listing: Listing; vehicle: Vehicle; today: string;
  soldToCustomerId?: string; soldPrice?: number; soldAt?: string; paymentMethod: PM;
  customerSaleId?: string; customerSaleItemId?: string;
}): Promise<Listing> {
  if (a.listing.listingStatus === "sold" && a.listing.customerSaleId) return a.listing;
  if (!a.soldToCustomerId || typeof a.soldPrice !== "number") throw new HttpError(409, "Customer and sold price are required to invoice this listing");
  const customer = await activeCustomer(db, a.orgId, a.soldToCustomerId);
  if (!customer) throw new HttpError(404, "Customer not found");
  const now = Date.now();
  const soldAt = normalizeDate(a.soldAt, a.today);
  const soldPrice = roundMoney(a.soldPrice);
  const salePublicId = a.customerSaleId ? normalizePublicId(a.customerSaleId) : await allocId(db, customerSales, "customerSales", a.orgId);
  await db.insert(customerSales).values({
    organizationId: a.orgId, publicId: salePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId: a.userId }),
    customerId: customer.publicId, customerPublicId: customer.publicId, saleDate: soldAt, amount: soldPrice,
    paymentMethod: a.paymentMethod, notes: `Vehicle sale ${a.vehicle.publicId} (${vehicleHeadline(a.vehicle)})`,
  });
  const linePublicId = a.customerSaleItemId ? normalizePublicId(a.customerSaleItemId) : await allocId(db, customerSaleItems, "customerSaleItems", a.orgId);
  await db.insert(customerSaleItems).values({
    organizationId: a.orgId, publicId: linePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId: a.userId }),
    customerSaleId: salePublicId, quantity: 1, unitPrice: soldPrice, discountAmount: 0, lineTotal: soldPrice, vatRate: 0,
    name: vehicleHeadline(a.vehicle), notes: a.vehicle.vin ? `VIN: ${a.vehicle.vin}` : undefined,
  });
  const listingRows = await db.update(vehicleSalesListings).set({
    listingStatus: "sold", soldAt, soldPrice, soldToCustomerId: customer.publicId, soldToCustomerPublicId: customer.publicId,
    customerSaleId: salePublicId, customerSalePublicId: salePublicId,
    updatedAt: now,
    updatedByUserId: a.userId,
    version: atomicVersionIncrement(vehicleSalesListings.version),
  }).where(and(
    eq(vehicleSalesListings.organizationId, a.orgId),
    eq(vehicleSalesListings.publicId, a.listing.publicId),
    eq(vehicleSalesListings.version, a.listing.version),
    isNull(vehicleSalesListings.deletedAt),
  )).returning();
  const listing = await resolveConditionalWrite({
    updated: listingRows,
    expectedVersion: a.listing.version,
    loadCurrent: () => rowByPublicId<Listing>(db, vehicleSalesListings, a.orgId, a.listing.publicId),
    safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, listingStatus: record.listingStatus, deletedAt: record.deletedAt }),
  });
  const vehicleRows = await db.update(vehicles).set({
    ownership: "customer", customerId: customer.publicId, customerPublicId: customer.publicId,
    updatedAt: now,
    updatedByUserId: a.userId,
    version: atomicVersionIncrement(vehicles.version),
  }).where(and(
    eq(vehicles.organizationId, a.orgId),
    eq(vehicles.publicId, a.vehicle.publicId),
    eq(vehicles.version, a.vehicle.version),
    isNull(vehicles.deletedAt),
  )).returning();
  await resolveConditionalWrite({
    updated: vehicleRows,
    expectedVersion: a.vehicle.version,
    loadCurrent: () => rowByPublicId<Vehicle>(db, vehicles, a.orgId, a.vehicle.publicId),
    safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, ownership: record.ownership, deletedAt: record.deletedAt }),
  });
  return listing;
}

async function ensureRentalSale(db: Db, a: {
  orgId: string; userId: string; rental: Rental; vehicle: Vehicle; customer: Customer; today: string;
  actualReturnAt?: string; returnMileage?: number; finalAmount?: number; damageNotes?: string; paymentMethod: PM;
  customerSaleId?: string; customerSaleItemId?: string;
}): Promise<Rental> {
  if (a.rental.agreementStatus === "completed" && a.rental.customerSaleId) return a.rental;
  if (!a.actualReturnAt) throw new HttpError(409, "Actual return date is required to invoice this rental");
  const now = Date.now();
  const totalAmount = roundMoney(
    typeof a.finalAmount === "number" ? a.finalAmount
      : a.rental.totalAmount ?? dayCount(a.rental.pickupAt, a.actualReturnAt) * Number(a.rental.dailyRate ?? 0),
  );
  const saleDate = normalizeDate(a.actualReturnAt, a.today);
  const salePublicId = a.customerSaleId ? normalizePublicId(a.customerSaleId) : await allocId(db, customerSales, "customerSales", a.orgId);
  await db.insert(customerSales).values({
    organizationId: a.orgId, publicId: salePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId: a.userId }),
    customerId: a.customer.publicId, customerPublicId: a.customer.publicId, saleDate, amount: totalAmount,
    paymentMethod: a.paymentMethod, notes: `Rental ${a.rental.publicId} (${vehicleHeadline(a.vehicle)})`,
  });
  const linePublicId = a.customerSaleItemId ? normalizePublicId(a.customerSaleItemId) : await allocId(db, customerSaleItems, "customerSaleItems", a.orgId);
  await db.insert(customerSaleItems).values({
    organizationId: a.orgId, publicId: linePublicId, createdAt: now, ...buildCreateSyncFields({ now, userId: a.userId }),
    customerSaleId: salePublicId, quantity: 1, unitPrice: totalAmount, discountAmount: 0, lineTotal: totalAmount, vatRate: 0,
    name: `${vehicleHeadline(a.vehicle)} rental`, notes: a.rental.publicId,
  });
  if (typeof a.returnMileage === "number") {
    const vehicleRows = await db.update(vehicles).set({
      mileage: a.returnMileage, mileageUpdatedAt: saleDate,
      updatedAt: now,
      updatedByUserId: a.userId,
      version: atomicVersionIncrement(vehicles.version),
    }).where(and(
      eq(vehicles.organizationId, a.orgId),
      eq(vehicles.publicId, a.vehicle.publicId),
      eq(vehicles.version, a.vehicle.version),
      isNull(vehicles.deletedAt),
    )).returning();
    await resolveConditionalWrite({
      updated: vehicleRows,
      expectedVersion: a.vehicle.version,
      loadCurrent: () => rowByPublicId<Vehicle>(db, vehicles, a.orgId, a.vehicle.publicId),
      safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, mileage: record.mileage, deletedAt: record.deletedAt }),
    });
  }
  const rentalRows = await db.update(rentalAgreements).set({
    agreementStatus: "completed", paymentStatus: "paid", actualReturnAt: a.actualReturnAt,
    returnMileage: a.returnMileage ?? null, totalAmount, damageNotes: opt(a.damageNotes) ?? a.rental.damageNotes,
    customerSaleId: salePublicId, customerSalePublicId: salePublicId,
    updatedAt: now,
    updatedByUserId: a.userId,
    version: atomicVersionIncrement(rentalAgreements.version),
  }).where(and(
    eq(rentalAgreements.organizationId, a.orgId),
    eq(rentalAgreements.publicId, a.rental.publicId),
    eq(rentalAgreements.version, a.rental.version),
    isNull(rentalAgreements.deletedAt),
  )).returning();
  return resolveConditionalWrite({
    updated: rentalRows,
    expectedVersion: a.rental.version,
    loadCurrent: () => rowByPublicId<Rental>(db, rentalAgreements, a.orgId, a.rental.publicId),
    safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, agreementStatus: record.agreementStatus, deletedAt: record.deletedAt }),
  });
}

async function loadBusinessProfile(env: Env, orgId: string): Promise<IssuerDetails> {
  const [row] = await getDb(env)
    .select()
    .from(businessProfile)
    .where(eq(businessProfile.organizationId, orgId))
    .limit(1);
  return row ?? {};
}

async function loadCurrency(db: Db, orgId: string) {
  const rows = await db.select().from(settings).where(eq(settings.organizationId, orgId)).limit(1);
  const s = rows[0];
  const dataCurrency = s?.data && typeof s.data === "object" ? (s.data as Record<string, unknown>).currency : undefined;
  return normalizeCurrency(s?.currency ?? (typeof dataCurrency === "string" ? dataCurrency : undefined));
}

async function getInvoiceByPublicId(db: Db, orgId: string, pid: string): Promise<Invoice | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(invoices)
    .where(and(eq(invoices.organizationId, orgId), eq(invoices.publicId, norm))).limit(1);
  return rows[0] ?? null;
}

async function findActiveInvoiceBySource(db: Db, orgId: string, sourceType: string, sourcePublicId: string) {
  const rows = await db.select().from(invoices).where(
    and(eq(invoices.organizationId, orgId), eq(invoices.sourceType, sourceType), eq(invoices.sourcePublicId, sourcePublicId)),
  );
  return rows.filter((r) => r.deletedAt == null).sort((l, r) => Number(r.createdAt) - Number(l.createdAt))[0] ?? null;
}

interface BuildArgs {
  organizationId: string;
  userId: string;
  session: OrgSession;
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
  extraDiscountAmount?: number;
  invoiceId?: string;
  syncId?: string;
  clientMutationId?: string;
  deviceId?: string;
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0);

/** Allocate the next sequential document number for (org, series) — one
 *  atomic statement, so it is race-safe even on the auto-commit HTTP driver. */
async function allocateDocumentNumber(db: Db, organizationId: string, series: string) {
  const now = Date.now();
  const rows = await db
    .insert(invoiceSequences)
    .values({ organizationId, series, lastNumber: 1, createdAt: now })
    .onConflictDoUpdate({
      target: [invoiceSequences.organizationId, invoiceSequences.series],
      set: { lastNumber: sql`${invoiceSequences.lastNumber} + 1`, updatedAt: now },
    })
    .returning({ lastNumber: invoiceSequences.lastNumber });
  const sequenceNumber = Number(rows[0]!.lastNumber);
  return {
    series,
    sequenceNumber,
    documentNumber: `${series}-${String(sequenceNumber).padStart(5, "0")}`,
  };
}

async function insertInvoiceSnapshot(db: Db, args: BuildArgs) {
  const existing = await findActiveInvoiceBySource(db, args.organizationId, args.sourceType, args.sourcePublicId);
  if (existing) return buildResponse(existing);

  const now = Date.now();
  const language = args.language ?? "el";
  const totals = {
    ...calculateTotals(args.lineItems, { totalOverride: args.totalOverride, extraDiscountAmount: args.extraDiscountAmount }),
    currency: args.currency,
  };
  const publicId = args.invoiceId
    ? normalizePublicId(args.invoiceId)
    : await allocatePublicId("invoices", (c) => existsPublicId(db, invoices, args.organizationId, c));

  const existingById = await getInvoiceByPublicId(db, args.organizationId, publicId);
  if (existingById) {
    if (existingById.deletedAt != null) throw new HttpError(409, "Invoice ID collision");
    if (existingById.sourceType !== args.sourceType || existingById.sourcePublicId !== args.sourcePublicId) {
      throw new HttpError(409, "Invoice ID collision");
    }
    return buildResponse(existingById);
  }

  const numbering = await allocateDocumentNumber(
    db,
    args.organizationId,
    DOCUMENT_SERIES[args.documentKind],
  );
  const labels = buildLabels(language, args.documentKind);
  if (args.titleOverride) labels.title = args.titleOverride;
  await db.insert(invoices).values({
    organizationId: args.organizationId,
    publicId,
    series: numbering.series,
    sequenceNumber: numbering.sequenceNumber,
    documentNumber: numbering.documentNumber,
    createdAt: now,
    createdByUserId: args.userId,
    ...buildCreateSyncFields({ now, userId: args.userId, syncId: args.syncId }),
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
    customerSnapshot:
      args.customerSnapshotOverride ??
      buildCustomerSnapshot(args.customer, args.customerFallbackName),
    lineItems: args.lineItems,
    totals,
    labels,
    sourceMetadata: args.sourceMetadata,
    notes: opt(args.notes),
    deliveryDetails: args.deliveryDetails,
  });
  const created = (await getInvoiceByPublicId(db, args.organizationId, publicId))!;
  const result = buildResponse(created);
  await logEntityActivity(
    { db, session: args.session, args: { clientMutationId: args.clientMutationId } },
    { action: "create", entityType: "invoice", before: null, after: created },
  );
  return result;
}

const isBusinessCustomer = (c: Customer | null): boolean =>
  c?.customerType === "business" || Boolean(c?.companyName);

/**
 * Greek document selection: the counterparty decides the document family.
 * Businesses get invoices (τιμολόγια — myDATA 1.1/2.1); individuals get retail
 * documents (ΑΛΠ 11.1 for goods, ΑΠΥ 11.2 for services).
 */
const documentKindForCustomer = (c: Customer | null): DocumentKind =>
  isBusinessCustomer(c) ? "sales_invoice" : "retail_receipt";

const serviceKindForCustomer = (
  c: Customer | null,
  businessKind: "service_invoice" | "rental_invoice",
): DocumentKind => (isBusinessCustomer(c) ? businessKind : "apy");

const goodsKindForCustomer = (
  c: Customer | null,
  businessKind: "sales_invoice" | "vehicle_sales_invoice",
): DocumentKind => (isBusinessCustomer(c) ? businessKind : "retail_receipt");

// ── handlers ────────────────────────────────────────────────────────────────

const listInvoices: RpcHandler = async ({ db, session }) => {
  const rows = await db.select().from(invoices).where(eq(invoices.organizationId, session.organizationId));
  return rows
    .filter((r) => r.deletedAt == null)
    .sort((l, r) => (r.issueDate ?? "").localeCompare(l.issueDate ?? "") || Number(r.createdAt) - Number(l.createdAt))
    .map(buildResponse);
};

const getInvoice: RpcHandler = async ({ db, session, args }) => {
  const inv = await getInvoiceByPublicId(db, session.organizationId, String(args.id));
  return inv && inv.deletedAt == null ? buildResponse(inv) : null;
};

const deleteInvoice: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "invoices.deleteInvoice",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "invoices", publicId: String(args.id) }]);
      const inv = await getInvoiceByPublicId(tx, orgId, String(args.id));
      if (!inv) throw new HttpError(404, "Invoice not found");
      const result = { success: true };
      if (inv.deletedAt != null) {
        return { result, entityKinds: ["invoices"], touchedSyncIds: [String(inv.syncId ?? inv.publicId)] };
      }
      // A document registered with ΑΑΔΕ can't just vanish from the books — cancel
      // it at myDATA first (mydata.cancelInvoice, owner/admin), then remove.
      if (inv.mydataMark && inv.mydataStatus === "submitted") {
        throw new HttpError(409, "This document is registered with myDATA — cancel the transmission first");
      }
      const now = Date.now();
      const rows = await tx.update(invoices).set({
        deletedAt: now,
        deletedByUserId: userId,
        updatedAt: now,
        updatedByUserId: userId,
        version: atomicVersionIncrement(invoices.version),
      }).where(and(
        eq(invoices.organizationId, orgId),
        eq(invoices.publicId, inv.publicId),
        eq(invoices.version, expectedVersion ?? inv.version),
        isNull(invoices.deletedAt),
      )).returning();
      await resolveConditionalWrite({
        updated: rows,
        expectedVersion: expectedVersion ?? inv.version,
        loadCurrent: () => getInvoiceByPublicId(tx, orgId, inv.publicId),
        safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, mydataStatus: record.mydataStatus, deletedAt: record.deletedAt }),
      });
      await logEntityActivity(
        { db: tx, session, args },
        { action: "delete", entityType: "invoice", before: inv, after: null },
      );
      return { result, entityKinds: ["invoices"], touchedSyncIds: [String(inv.syncId ?? inv.publicId)] };
    },
  );
};

const updateInvoiceLanguage: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "invoices.updateInvoiceLanguage",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "invoices", publicId: String(args.id) }]);
      const inv = await getInvoiceByPublicId(tx, orgId, String(args.id));
      if (!inv || inv.deletedAt != null) throw new HttpError(404, "Invoice not found");
      const language = args.language as Language;
      const nextMeta = translateSourceMetadataLabels(
        inv.sourceMetadata as Array<{ label: string; value: string }> | undefined,
        language,
      );
      const now = Date.now();
      const rows = await tx.update(invoices).set({
        language,
        labels: buildLabels(language, inv.documentKind as DocumentKind),
        ...(nextMeta ? { sourceMetadata: nextMeta } : {}),
        updatedAt: now,
        updatedByUserId: userId,
        version: atomicVersionIncrement(invoices.version),
      }).where(and(
        eq(invoices.organizationId, orgId),
        eq(invoices.publicId, inv.publicId),
        eq(invoices.version, expectedVersion ?? inv.version),
        isNull(invoices.deletedAt),
      )).returning();
      const updated = await resolveConditionalWrite({
        updated: rows,
        expectedVersion: expectedVersion ?? inv.version,
        loadCurrent: () => getInvoiceByPublicId(tx, orgId, inv.publicId),
        safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, language: record.language, deletedAt: record.deletedAt }),
      });
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "invoice", before: inv, after: updated },
      );
      const result = buildResponse(updated);
      return { result, entityKinds: ["invoices"], touchedSyncIds: [String(updated.syncId ?? updated.publicId)] };
    },
  );
};

const createCustomerSaleInvoice: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const saleNorm = safeNormalizePublicId(args.id);
  if (!saleNorm) throw new HttpError(404, "Customer sale not found");
  const org = await loadBusinessProfile(env, orgId);
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "invoices.createCustomerSaleInvoice",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [
        { table: "customer_sales", publicId: saleNorm },
        { table: "invoice_source:customer_sale", publicId: saleNorm },
      ]);
      const existing = await findActiveInvoiceBySource(tx, orgId, "customer_sale", saleNorm);
      if (existing) return { result: buildResponse(existing), entityKinds: ["invoices"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
      const saleRows = await tx.select().from(customerSales)
        .where(and(eq(customerSales.organizationId, orgId), eq(customerSales.publicId, saleNorm))).limit(1);
      const sale = saleRows[0];
      if (!sale || sale.deletedAt != null) throw new HttpError(404, "Customer sale not found");
      if (expectedVersion !== undefined && sale.version !== expectedVersion) {
        throw new RpcError({
          status: 409, code: "VERSION_CONFLICT", message: "The customer sale changed since it was loaded.",
          details: { expectedVersion, currentVersion: sale.version, tombstone: false },
        });
      }
      const items = (await tx.select().from(customerSaleItems)
        .where(and(eq(customerSaleItems.organizationId, orgId), eq(customerSaleItems.customerSaleId, sale.publicId))))
        .filter((item) => item.deletedAt == null);
      let customer: Customer | null = null;
      if (sale.customerPublicId) {
        const rows = await tx.select().from(customers)
          .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, sale.customerPublicId))).limit(1);
        customer = rows[0] && rows[0].deletedAt == null ? rows[0] : null;
      }
      const currency = await loadCurrency(tx, orgId);
      const lines = items.length > 0
        ? items.map((item) => lineFromGross({
            id: item.publicId, description: item.name ?? item.notes ?? "Line item",
            quantity: Number(item.quantity ?? 1), unit: item.unitLabel ?? "pcs",
            unitPrice: Number(item.unitPrice ?? 0), discountAmount: Number(item.discountAmount ?? 0),
            vatRate: Number(item.vatRate ?? 0), grossAmount: Number(item.lineTotal ?? 0), notes: item.notes ?? undefined,
          }))
        : [lineFromGross({ id: sale.publicId, description: `Customer sale ${sale.publicId}`, grossAmount: Number(sale.amount ?? 0) })];
      const result = await insertInvoiceSnapshot(tx, {
        organizationId: orgId, userId, session, org,
        sourceType: "customer_sale", sourcePublicId: sale.publicId, sourceSalePublicId: sale.publicId,
        documentKind: documentKindForCustomer(customer), language: args.language,
        issueDate: args.issueDate ?? sale.saleDate ?? undefined, dueDate: args.dueDate,
        currency, paymentMethod: sale.paymentMethod as PaymentMethod | undefined,
        customer, customerFallbackName: "Walk-in customer", lineItems: lines,
        sourceMetadata: [{ label: args.language === "en" ? "Sale ID" : "Αρ. πώλησης", value: sale.publicId }],
        notes: args.notes ?? sale.notes ?? undefined,
        totalOverride: Number(sale.amount ?? calculateTotals(lines).grossAmount),
        syncId: args.syncId, clientMutationId: args.clientMutationId, deviceId: args.deviceId,
      });
      return { result, entityKinds: ["invoices"], touchedSyncIds: [String(result.syncId ?? result.publicId)] };
    },
  );
};

const createRepairOrderInvoice: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const org = await loadBusinessProfile(env, orgId);
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "invoices.createRepairOrderInvoice",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const initial = await loadRepairOrderSource(tx, orgId, String(args.id));
      await lockMutationResources(tx, [
        { table: "repair_orders", publicId: initial.repairOrder.publicId },
        { table: "invoice_source:vehicle_repair_order", publicId: initial.repairOrder.publicId },
        ...initial.items.filter((item) => item.inventoryItemId)
          .map((item) => ({ table: "inventory_items", publicId: String(item.inventoryItemId) })),
      ]);
      const active = await findActiveInvoiceBySource(tx, orgId, "vehicle_repair_order", initial.repairOrder.publicId);
      if (active) return { result: buildResponse(active), entityKinds: ["invoices"], touchedSyncIds: [String(active.syncId ?? active.publicId)] };
      const source = await loadRepairOrderSource(tx, orgId, initial.repairOrder.publicId);
      if (expectedVersion !== undefined && source.repairOrder.version !== expectedVersion) {
        throw new RpcError({
          status: 409, code: "VERSION_CONFLICT", message: "The repair order changed since it was loaded.",
          details: { expectedVersion, currentVersion: source.repairOrder.version, tombstone: false },
        });
      }
      if (!source.customer) throw new HttpError(409, "Repair order must have a customer to invoice");
      const paymentMethod = (args.paymentMethod ?? "cash") as PaymentMethod;
      const today = businessToday(session);
      const issueDate = normalizeDate(args.issueDate ?? source.repairOrder.closedAt ?? undefined, today);
      const repairOrder = await ensureRepairOrderSale(tx, {
        orgId, userId, repairOrder: source.repairOrder, items: source.items, customer: source.customer,
        paymentMethod, issueDate, today, customerSaleId: args.customerSaleId,
        customerSaleItems: args.customerSaleItems, stockMovements: args.stockMovements,
      });
      const currency = await loadCurrency(tx, orgId);
      const lines = source.items.map((item) => lineFromNet({
        id: item.publicId, description: item.description ?? item.notes ?? "Repair work",
        quantity: Number(item.quantity ?? 1), unit: item.lineType === "labor" ? "h" : "pcs",
        unitPrice: Number(item.unitPrice ?? 0), discountAmount: Number(item.discountAmount ?? 0),
        vatRate: Number(item.vatRate ?? 0), netAmount: Number(item.lineTotal ?? 0), notes: item.notes,
      }));
      const result = await insertInvoiceSnapshot(tx, {
        organizationId: orgId, userId, session, org,
        sourceType: "vehicle_repair_order", sourcePublicId: repairOrder.publicId,
        sourceSalePublicId: repairOrder.customerSalePublicId ?? undefined,
        documentKind: serviceKindForCustomer(source.customer, "service_invoice"),
        language: args.language, issueDate, dueDate: args.dueDate, currency, paymentMethod,
        customer: source.customer, lineItems: lines,
        sourceMetadata: [
          { label: args.language === "en" ? "Repair order ID" : "Αρ. εντολής", value: repairOrder.publicId },
          { label: args.language === "en" ? "Vehicle" : "Όχημα", value: vehicleHeadline(source.vehicle) },
          ...(source.vehicle?.vin ? [{ label: "VIN", value: source.vehicle.vin }] : []),
          ...(source.vehicle?.licensePlate ? [{ label: args.language === "en" ? "Plate" : "Πινακίδα", value: source.vehicle.licensePlate }] : []),
        ],
        notes: args.notes ?? repairOrder.notes ?? undefined,
        totalOverride: Number(repairOrder.totalAmount ?? calculateTotals(lines).grossAmount),
        extraDiscountAmount: Number(repairOrder.discountAmount ?? 0),
        invoiceId: args.invoiceId, syncId: args.syncId, clientMutationId: args.clientMutationId, deviceId: args.deviceId,
      });
      return {
        result,
        entityKinds: ["invoices", "repairOrders", "customerSales", "customerSaleItems", "inventoryItems", "inventoryStockMovements"],
        touchedSyncIds: [String(result.syncId ?? result.publicId), String(repairOrder.syncId ?? repairOrder.publicId)],
      };
    },
  );
};

const createVehicleSaleInvoice: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const org = await loadBusinessProfile(env, orgId);
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "invoices.createVehicleSaleInvoice",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const initial = await loadListingSource(tx, orgId, String(args.id));
      await lockMutationResources(tx, [
        { table: "vehicle_sales_listings", publicId: initial.listing.publicId },
        { table: "vehicles", publicId: String(initial.listing.vehicleId ?? "") },
        { table: "customers", publicId: String(args.soldToCustomerId ?? initial.listing.soldToCustomerPublicId ?? "") },
        { table: "invoice_source:vehicle_sale_listing", publicId: initial.listing.publicId },
      ]);
      const active = await findActiveInvoiceBySource(tx, orgId, "vehicle_sale_listing", initial.listing.publicId);
      if (active) return { result: buildResponse(active), entityKinds: ["invoices"], touchedSyncIds: [String(active.syncId ?? active.publicId)] };
      const source = await loadListingSource(tx, orgId, initial.listing.publicId);
      if (expectedVersion !== undefined && source.listing.version !== expectedVersion) {
        throw new RpcError({
          status: 409, code: "VERSION_CONFLICT", message: "The vehicle listing changed since it was loaded.",
          details: { expectedVersion, currentVersion: source.listing.version, tombstone: false },
        });
      }
      if (!source.vehicle) throw new HttpError(404, "Vehicle not found");
      const paymentMethod = (args.paymentMethod ?? "transfer") as PaymentMethod;
      const listing = await ensureListingSale(tx, {
        orgId, userId, listing: source.listing, vehicle: source.vehicle, today: businessToday(session),
        soldToCustomerId: args.soldToCustomerId, soldPrice: args.soldPrice, soldAt: args.soldAt ?? args.issueDate,
        paymentMethod, customerSaleId: args.customerSaleId, customerSaleItemId: args.customerSaleItemId,
      });
      const refreshed = await loadListingSource(tx, orgId, listing.publicId);
      const total = Number(listing.soldPrice ?? args.soldPrice ?? 0);
      const currency = await loadCurrency(tx, orgId);
      const lines = [lineFromGross({
        id: listing.publicId, description: vehicleHeadline(source.vehicle), quantity: 1, unit: "vehicle",
        unitPrice: total, grossAmount: total, vatRate: 0, notes: source.vehicle.vin ? `VIN: ${source.vehicle.vin}` : undefined,
      })];
      const result = await insertInvoiceSnapshot(tx, {
        organizationId: orgId, userId, session, org,
        sourceType: "vehicle_sale_listing", sourcePublicId: listing.publicId,
        sourceSalePublicId: listing.customerSalePublicId ?? undefined,
        documentKind: goodsKindForCustomer(refreshed.customer, "vehicle_sales_invoice"),
        language: args.language,
        issueDate: args.issueDate ?? listing.soldAt ?? undefined, dueDate: args.dueDate, currency, paymentMethod,
        customer: refreshed.customer, lineItems: lines,
        sourceMetadata: [
          { label: args.language === "en" ? "Listing ID" : "Αρ. καταχώρισης", value: listing.publicId },
          { label: args.language === "en" ? "Vehicle" : "Όχημα", value: vehicleHeadline(source.vehicle) },
          ...(source.vehicle.vin ? [{ label: "VIN", value: source.vehicle.vin }] : []),
          ...(source.vehicle.licensePlate ? [{ label: args.language === "en" ? "Plate" : "Πινακίδα", value: source.vehicle.licensePlate }] : []),
        ],
        notes: args.notes ?? listing.description ?? undefined, totalOverride: total,
        invoiceId: args.invoiceId, syncId: args.syncId, clientMutationId: args.clientMutationId, deviceId: args.deviceId,
      });
      return {
        result,
        entityKinds: ["invoices", "vehicleSalesListings", "vehicles", "customerSales", "customerSaleItems"],
        touchedSyncIds: [String(result.syncId ?? result.publicId), String(listing.syncId ?? listing.publicId)],
      };
    },
  );
};

const createVehicleRentalInvoice: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const org = await loadBusinessProfile(env, orgId);
  return runOrgMutation(
    {
      pool: pool ?? createPool(env), organizationId: orgId,
      operationName: "invoices.createVehicleRentalInvoice",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const initial = await loadRentalSource(tx, orgId, String(args.id));
      await lockMutationResources(tx, [
        { table: "rental_agreements", publicId: initial.rental.publicId },
        { table: "vehicles", publicId: String(initial.rental.vehicleId ?? "") },
        { table: "customers", publicId: String(initial.rental.customerPublicId ?? "") },
        { table: "invoice_source:vehicle_rental", publicId: initial.rental.publicId },
      ]);
      const active = await findActiveInvoiceBySource(tx, orgId, "vehicle_rental", initial.rental.publicId);
      if (active) return { result: buildResponse(active), entityKinds: ["invoices"], touchedSyncIds: [String(active.syncId ?? active.publicId)] };
      const source = await loadRentalSource(tx, orgId, initial.rental.publicId);
      if (expectedVersion !== undefined && source.rental.version !== expectedVersion) {
        throw new RpcError({
          status: 409, code: "VERSION_CONFLICT", message: "The rental agreement changed since it was loaded.",
          details: { expectedVersion, currentVersion: source.rental.version, tombstone: false },
        });
      }
      if (!source.vehicle) throw new HttpError(404, "Vehicle not found");
      if (!source.customer) throw new HttpError(409, "Rental agreement must have a customer");
      const paymentMethod = (args.paymentMethod ?? "card") as PaymentMethod;
      const rental = await ensureRentalSale(tx, {
        orgId, userId, rental: source.rental, vehicle: source.vehicle, customer: source.customer, today: businessToday(session),
        actualReturnAt: args.actualReturnAt, returnMileage: args.returnMileage, finalAmount: args.finalAmount,
        damageNotes: args.damageNotes, paymentMethod, customerSaleId: args.customerSaleId, customerSaleItemId: args.customerSaleItemId,
      });
      const rentalDays = dayCount(rental.pickupAt, rental.actualReturnAt ?? rental.expectedReturnAt);
      const total = Number(rental.totalAmount ?? args.finalAmount ?? 0);
      const currency = await loadCurrency(tx, orgId);
      const lines = [lineFromGross({
        id: rental.publicId, description: `${vehicleHeadline(source.vehicle)} rental`, quantity: rentalDays,
        unit: args.language === "en" ? "days" : "ημ.",
        unitPrice: rentalDays > 0 ? roundMoney(total / rentalDays) : Number(rental.dailyRate),
        grossAmount: total, vatRate: 0, notes: rental.damageNotes ?? undefined,
      })];
      const result = await insertInvoiceSnapshot(tx, {
        organizationId: orgId, userId, session, org,
        sourceType: "vehicle_rental", sourcePublicId: rental.publicId,
        sourceSalePublicId: rental.customerSalePublicId ?? undefined,
        documentKind: serviceKindForCustomer(source.customer, "rental_invoice"),
        language: args.language,
        issueDate: args.issueDate ?? normalizeDate(rental.actualReturnAt ?? undefined, businessToday(session)), dueDate: args.dueDate, currency, paymentMethod,
        customer: source.customer, lineItems: lines,
        sourceMetadata: [
          { label: args.language === "en" ? "Rental ID" : "Αρ. μίσθωσης", value: rental.publicId },
          { label: args.language === "en" ? "Vehicle" : "Όχημα", value: vehicleHeadline(source.vehicle) },
          { label: args.language === "en" ? "Rental period" : "Περίοδος μίσθωσης", value: `${rental.pickupAt} - ${rental.actualReturnAt ?? rental.expectedReturnAt}` },
          ...(typeof rental.pickupMileage === "number" ? [{ label: args.language === "en" ? "Pickup mileage" : "Χλμ. παραλαβής", value: String(rental.pickupMileage) }] : []),
          ...(typeof rental.returnMileage === "number" ? [{ label: args.language === "en" ? "Return mileage" : "Χλμ. επιστροφής", value: String(rental.returnMileage) }] : []),
        ],
        notes: args.notes ?? rental.notes ?? undefined, totalOverride: total,
        invoiceId: args.invoiceId, syncId: args.syncId, clientMutationId: args.clientMutationId, deviceId: args.deviceId,
      });
      return {
        result,
        entityKinds: ["invoices", "rentalAgreements", "vehicles", "customerSales", "customerSaleItems"],
        touchedSyncIds: [String(result.syncId ?? result.publicId), String(rental.syncId ?? rental.publicId)],
      };
    },
  );
};

/**
 * Πιστωτικό τιμολόγιο — a credit note that fully credits an issued document.
 * A new numbered document in the ΠΤ series referencing the original
 * (relatedInvoicePublicId → myDATA "associated" correlation in P2). One active
 * credit note per document; amounts mirror the original (the document type
 * conveys direction — lines stay positive).
 */
const createCreditNote: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const org = await loadBusinessProfile(env, orgId);
  return runOrgMutation(
    {
      pool: pool ?? createPool(env),
      organizationId: orgId,
      operationName: "invoices.createCreditNote",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [
        { table: "invoices", publicId: String(args.id) },
        { table: "invoice_source:invoice_credit", publicId: String(args.id) },
      ]);
      const original = await getInvoiceByPublicId(tx, orgId, String(args.id));
      if (!original || original.deletedAt != null) throw new HttpError(404, "Invoice not found");
      if (expectedVersion !== undefined && original.version !== expectedVersion) {
        throw new RpcError({
          status: 409,
          code: "VERSION_CONFLICT",
          message: "The invoice changed since it was loaded.",
          details: { expectedVersion, currentVersion: original.version, tombstone: false },
        });
      }
      if (original.documentKind === "credit_note") throw new HttpError(409, "A credit note cannot be credited");
      if (original.documentKind === "delivery_note") throw new HttpError(409, "Delivery notes cannot be credited");
      if (original.cancelledAt != null) throw new HttpError(409, "Cancelled documents cannot be credited");
      const existing = await findActiveInvoiceBySource(tx, orgId, "invoice_credit", original.publicId);
      if (existing) {
        return {
          result: buildResponse(existing),
          entityKinds: ["invoices"],
          touchedSyncIds: [String(existing.syncId ?? existing.publicId)],
        };
      }
      const language = (args.language as Language | undefined) ?? (original.language as Language);
      const creditedKind = original.documentKind as DocumentKind;
      const isRetail = RETAIL_KINDS.has(creditedKind);
      const lines = original.lineItems as LineSnapshot[];
      const originalTotals = original.totals as { grossAmount?: number; discountAmount?: number };
      const result = await insertInvoiceSnapshot(tx, {
        organizationId: orgId, userId, session, org,
        sourceType: "invoice_credit",
        sourcePublicId: original.publicId,
        documentKind: "credit_note",
        mydataDocTypeOverride: creditNoteMydataType(creditedKind),
        titleOverride: isRetail
          ? (language === "en" ? "Retail Credit Note" : "Πιστωτικό Λιανικής")
          : undefined,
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
        deviceId: args.deviceId,
      });
      return {
        result,
        entityKinds: ["invoices"],
        touchedSyncIds: [String(result.syncId ?? result.publicId)],
      };
    },
  );
};

/**
 * Δελτίο Αποστολής — a numbered transport document (DA series, myDATA 9.3)
 * issued BEFORE goods move, from a customer sale. Lines carry quantities
 * only (no money). One active delivery note per sale. Transport data lives
 * in deliveryDetails; status lifecycle issued → in_transit → delivered.
 */
const createDeliveryNote: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const saleNorm = safeNormalizePublicId(args.id);
  if (!saleNorm) throw new HttpError(404, "Customer sale not found");
  const org = await loadBusinessProfile(env, orgId);
  return runOrgMutation(
    {
      pool: pool ?? createPool(env),
      organizationId: orgId,
      operationName: "invoices.createDeliveryNote",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [
        { table: "customer_sales", publicId: saleNorm },
        { table: "invoice_source:customer_sale_delivery", publicId: saleNorm },
      ]);
      const existing = await findActiveInvoiceBySource(tx, orgId, "customer_sale_delivery", saleNorm);
      if (existing) {
        return { result: buildResponse(existing), entityKinds: ["invoices"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
      }
      const saleRows = await tx.select().from(customerSales)
        .where(and(eq(customerSales.organizationId, orgId), eq(customerSales.publicId, saleNorm))).limit(1);
      const sale = saleRows[0];
      if (!sale || sale.deletedAt != null) throw new HttpError(404, "Customer sale not found");
      if (expectedVersion !== undefined && sale.version !== expectedVersion) {
        throw new RpcError({
          status: 409, code: "VERSION_CONFLICT", message: "The customer sale changed since it was loaded.",
          details: { expectedVersion, currentVersion: sale.version, tombstone: false },
        });
      }
      const items = (await tx.select().from(customerSaleItems)
        .where(and(
          eq(customerSaleItems.organizationId, orgId),
          eq(customerSaleItems.customerSaleId, sale.publicId),
        )))
        .filter((item) => item.deletedAt == null);
      let customer: Customer | null = null;
      if (sale.customerPublicId) {
        const rows = await tx.select().from(customers)
          .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, sale.customerPublicId))).limit(1);
        customer = rows[0] && rows[0].deletedAt == null ? rows[0] : null;
      }
      const currency = await loadCurrency(tx, orgId);
      const lines: LineSnapshot[] = (items.length > 0
        ? items.map((item) => ({
            id: item.publicId,
            description: item.name ?? item.notes ?? "Line item",
            quantity: Math.max(1, Number(item.quantity ?? 1)),
            unit: item.unitLabel ?? "pcs",
          }))
        : [{ id: sale.publicId, description: `Customer sale ${sale.publicId}`, quantity: 1, unit: "pcs" }]
      ).map((line) => ({
        ...line, unitPrice: 0, discountAmount: 0, vatRate: 0, netAmount: 0, vatAmount: 0, grossAmount: 0,
      }));
      const purpose = typeof args.purpose === "string" && args.purpose in DELIVERY_PURPOSES ? args.purpose : "sale";
      const issuerStreet = [org.street, org.streetNumber].filter(Boolean).join(" ").trim();
      const defaultLoading = [issuerStreet, org.postalCode, org.city].filter(Boolean).join(", ");
      const defaultUnloading = [customer?.address, customer?.postalCode, customer?.city].filter(Boolean).join(", ");
      const result = await insertInvoiceSnapshot(tx, {
        organizationId: orgId, userId, session, org,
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
        syncId: args.syncId, clientMutationId: args.clientMutationId, deviceId: args.deviceId,
      });
      return { result, entityKinds: ["invoices"], touchedSyncIds: [String(result.syncId ?? result.publicId)] };
    },
  );
};

const DELIVERY_STATUSES = new Set(["issued", "in_transit", "delivered"]);

const updateDeliveryStatus: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const status = String(args.status ?? "");
  if (!DELIVERY_STATUSES.has(status)) throw new HttpError(400, "Invalid delivery status");
  return runOrgMutation(
    {
      pool: pool ?? createPool(env),
      organizationId: orgId,
      operationName: "invoices.updateDeliveryStatus",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "invoices", publicId: String(args.id) }]);
      const inv = await getInvoiceByPublicId(tx, orgId, String(args.id));
      if (!inv || inv.deletedAt != null) throw new HttpError(404, "Invoice not found");
      if (inv.documentKind !== "delivery_note") {
        throw new HttpError(409, "Only delivery notes carry a delivery status");
      }
      const currentDetails = (inv.deliveryDetails as Record<string, unknown>) ?? {};
      if (currentDetails.status === status) {
        return {
          result: buildResponse(inv),
          entityKinds: ["invoices"],
          touchedSyncIds: [String(inv.syncId ?? inv.publicId)],
        };
      }
      const now = Date.now();
      const details = { ...currentDetails };
      details.status = status;
      details.deliveredAt = status === "delivered" ? now : null;
      const rows = await tx.update(invoices).set({
        deliveryDetails: details,
        updatedAt: now,
        updatedByUserId: userId,
        version: atomicVersionIncrement(invoices.version),
      }).where(and(
        eq(invoices.organizationId, orgId),
        eq(invoices.publicId, inv.publicId),
        eq(invoices.version, expectedVersion ?? inv.version),
        isNull(invoices.deletedAt),
      )).returning();
      const updated = await resolveConditionalWrite({
        updated: rows,
        expectedVersion: expectedVersion ?? inv.version,
        loadCurrent: () => getInvoiceByPublicId(tx, orgId, inv.publicId),
        safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deliveryDetails: record.deliveryDetails, deletedAt: record.deletedAt }),
      });
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "invoice", before: inv, after: updated },
      );
      return {
        result: buildResponse(updated),
        entityKinds: ["invoices"],
        touchedSyncIds: [String(updated.syncId ?? updated.publicId)],
      };
    },
  );
};

const escapeHtml = (v: string) =>
  v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

type PreparedInvoiceEmail = {
  invoicePublicId: string;
  invoiceSyncId: string;
  to: string;
  subject: string;
  bodyText: string;
  docNumber: string;
  configured: boolean;
  providerIdempotencyKey: string;
};

function prepareInvoiceEmail(
  inv: Invoice,
  args: Record<string, unknown>,
  configured: boolean,
  providerIdempotencyKey: string,
): PreparedInvoiceEmail {
  const customer = inv.customerSnapshot as { name?: string; email?: string } | null;
  const to = (opt(args.to as string) ?? customer?.email ?? "").trim();
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
    throw new HttpError(400, "A valid recipient email is required");
  }
  if (!String(args.pdfBase64 ?? "")) {
    throw new HttpError(400, "The document PDF is required");
  }

  const labels = inv.labels as { title?: string } | null;
  const docTitle = labels?.title ?? "Document";
  const docNumber = inv.documentNumber ?? inv.publicId;
  const issuer = inv.issuerSnapshot as { name?: string } | null;
  const issuerName = issuer?.name ?? "";
  const language = (inv.language as Language) === "en" ? "en" : "el";
  const subject = opt(args.subject as string) ??
    `${docTitle} ${docNumber}${issuerName ? ` — ${issuerName}` : ""}`;
  const bodyText = opt(args.message as string) ?? (language === "en"
    ? `Dear ${customer?.name ?? "customer"},\n\nPlease find attached ${docTitle} ${docNumber}.\n\n${issuerName}`
    : `Αγαπητέ/ή ${customer?.name ?? "πελάτη"},\n\nΕπισυνάπτεται ${docTitle} ${docNumber}.\n\n${issuerName}`);

  return {
    invoicePublicId: inv.publicId,
    invoiceSyncId: String(inv.syncId ?? inv.publicId),
    to,
    subject,
    bodyText,
    docNumber,
    configured,
    providerIdempotencyKey,
  };
}

/**
 * Email an issued document's PDF to the customer (editor+). The PDF is
 * rendered client-side (@react-pdf runs in the browser) and passed as base64,
 * so this handler just addresses + sends it via Resend and records the send.
 * Degrades gracefully when email is not configured (returns skipped:true).
 */
const emailInvoice: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const activePool = pool ?? createPool(env);
  const clientMutationId = String(args.clientMutationId ?? "").trim();
  const configured = emailConfigured(env);
  const invoicePublicId = safeNormalizePublicId(args.id);
  if (!invoicePublicId) throw new HttpError(404, "Invoice not found");
  const providerIdempotencyKey = `invoice-email:${orgId}:${invoicePublicId}:${clientMutationId}`;
  const prepared = await runOrgMutation(
    {
      pool: activePool,
      organizationId: orgId,
      operationName: "invoices.emailInvoice",
      clientMutationId,
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: {
        isolation: "read-committed",
        versionPolicy: "optional",
        externalEffects: configured
          ? [{ kind: "email", delivery: "transactional-outbox" }]
          : "none",
      },
    },
    async ({ tx, expectedVersion, requestHash }) => {
      await lockMutationResources(tx, [{ table: "invoices", publicId: invoicePublicId }]);
      const inv = await getInvoiceByPublicId(tx, orgId, invoicePublicId);
      if (!inv || inv.deletedAt != null) throw new HttpError(404, "Invoice not found");
      if (expectedVersion !== undefined && inv.version !== expectedVersion) {
        throw new RpcError({
          status: 409,
          code: "VERSION_CONFLICT",
          message: "The invoice changed since it was loaded.",
          details: {
            expectedVersion,
            currentVersion: inv.version,
            tombstone: false,
            current: {
              publicId: inv.publicId,
              version: inv.version,
              lastEmailedAt: inv.lastEmailedAt,
            },
          },
        });
      }
      const next = prepareInvoiceEmail(
        inv,
        args,
        configured,
        providerIdempotencyKey,
      );
      if (configured) {
        await enqueueExternalIntent(tx, {
          scopeType: "organization",
          scopeId: orgId,
          operation: "invoices.emailInvoice",
          provider: "resend",
          idempotencyKey: clientMutationId,
          requestHash,
          providerIdempotencyKey,
          actorUserId: userId,
        });
      }
      return {
        result: next,
        entityKinds: configured ? ["externalIntents"] : [],
        touchedSyncIds: [next.invoiceSyncId],
      };
    },
  );

  if (!prepared.configured) {
    return { sent: false, skipped: true, to: prepared.to, configured: false };
  }

  const claim = await beginExternalEffect({
    pool: activePool,
    scopeType: "organization",
    scopeId: orgId,
    operation: "invoices.emailInvoice",
    provider: "resend",
    clientMutationId,
    providerIdempotencyKey: prepared.providerIdempotencyKey,
    request: args,
    actorUserId: userId,
  });
  let providerResultId = claim.kind === "confirmed"
    ? claim.intent.providerResultId
    : null;
  if (claim.kind === "execute") {
    try {
      const sendResult = await sendMail(env, {
        to: prepared.to,
        subject: prepared.subject,
        text: prepared.bodyText,
        html: `<p>${escapeHtml(prepared.bodyText).replace(/\n/g, "<br>")}</p>`,
        attachments: [{
          filename: `${prepared.docNumber}.pdf`,
          content: String(args.pdfBase64),
        }],
        idempotencyKey: prepared.providerIdempotencyKey,
      });
      if (sendResult.skipped) {
        await failExternalEffect({
          pool: activePool,
          claim,
          errorCode: "RESEND_NOT_CONFIGURED",
        });
        return { sent: false, skipped: true, to: prepared.to, configured: false };
      }
      providerResultId = sendResult.id;
    } catch (error) {
      if (error instanceof ResendRejectedError) {
        await failExternalEffect({
          pool: activePool,
          claim,
          errorCode: `RESEND_REJECTED_${error.status}`,
        });
        throw new RpcError({
          status: 502,
          code: "EMAIL_PROVIDER_REJECTED",
          message: "The email provider rejected the invoice email.",
          retryable: false,
          cause: error,
        });
      }
      await markExternalEffectUnknown({
        pool: activePool,
        claim,
        errorCode: externalErrorCode(error, "RESEND_INVOICE_EMAIL"),
      });
      throw externalOutcomeUnknown(claim, error);
    }
    try {
      await confirmExternalEffect({
        pool: activePool,
        claim,
        providerRequestId: providerResultId,
        providerResultId,
      });
    } catch (error) {
      try {
        await markExternalEffectUnknown({
          pool: activePool,
          claim,
          providerRequestId: providerResultId,
          errorCode: "RESEND_CONFIRMATION_PERSIST_FAILED",
        });
      } catch (settlementError) {
        throw externalOutcomeUnknown(claim, settlementError);
      }
      throw externalOutcomeUnknown(claim, error);
    }
  }

  const result = {
    sent: true,
    skipped: false,
    to: prepared.to,
    configured: true,
  };
  return runOrgMutation(
    {
      pool: activePool,
      organizationId: orgId,
      operationName: "invoices.emailInvoice.confirmation",
      clientMutationId: `${clientMutationId}:confirmation`,
      request: {
        invoicePublicId: prepared.invoicePublicId,
        intentId: claim.intent.id,
        providerResultId,
        to: prepared.to,
      },
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: {
        isolation: "read-committed",
        versionPolicy: "not-applicable",
        externalEffects: "none",
      },
    },
    async ({ tx }) => {
      await lockMutationResources(tx, [{
        table: "invoices",
        publicId: prepared.invoicePublicId,
      }]);
      const inv = await getInvoiceByPublicId(tx, orgId, prepared.invoicePublicId);
      if (!inv || inv.deletedAt != null) {
        return {
          result,
          entityKinds: ["externalIntents"],
          touchedSyncIds: [prepared.invoiceSyncId],
        };
      }
      const now = Date.now();
      const rows = await tx.update(invoices).set({
        lastEmailedAt: now,
        lastEmailedTo: prepared.to,
        updatedAt: now,
        updatedByUserId: userId,
        version: atomicVersionIncrement(invoices.version),
      }).where(and(
        eq(invoices.organizationId, orgId),
        eq(invoices.publicId, inv.publicId),
        eq(invoices.version, inv.version),
        isNull(invoices.deletedAt),
      )).returning();
      const updated = await resolveConditionalWrite({
        updated: rows,
        expectedVersion: inv.version,
        loadCurrent: () => getInvoiceByPublicId(tx, orgId, inv.publicId),
        safeCurrent: (record) => ({
          publicId: record.publicId,
          version: record.version,
          lastEmailedAt: record.lastEmailedAt,
          deletedAt: record.deletedAt,
        }),
      });
      await logEntityActivity(
        { db: tx, session, args: { clientMutationId } },
        { action: "update", entityType: "invoice", before: inv, after: updated },
      );
      return {
        result,
        entityKinds: ["invoices", "externalIntents"],
        touchedSyncIds: [String(updated.syncId ?? updated.publicId)],
      };
    },
  );
};

export const invoiceHandlers: Record<string, RpcHandler> = {
  "invoices.listInvoices": listInvoices,
  "invoices.getInvoice": getInvoice,
  "invoices.deleteInvoice": deleteInvoice,
  "invoices.emailInvoice": emailInvoice,
  "invoices.updateInvoiceLanguage": updateInvoiceLanguage,
  "invoices.createCustomerSaleInvoice": createCustomerSaleInvoice,
  "invoices.createRepairOrderInvoice": createRepairOrderInvoice,
  "invoices.createVehicleSaleInvoice": createVehicleSaleInvoice,
  "invoices.createVehicleRentalInvoice": createVehicleRentalInvoice,
  "invoices.createCreditNote": createCreditNote,
  "invoices.createDeliveryNote": createDeliveryNote,
  "invoices.updateDeliveryStatus": updateDeliveryStatus,
};

export const invoiceMutations = [
  "invoices.deleteInvoice",
  "invoices.emailInvoice",
  "invoices.updateInvoiceLanguage",
  "invoices.createCustomerSaleInvoice",
  "invoices.createRepairOrderInvoice",
  "invoices.createVehicleSaleInvoice",
  "invoices.createVehicleRentalInvoice",
  "invoices.createCreditNote",
  "invoices.createDeliveryNote",
  "invoices.updateDeliveryStatus",
];
