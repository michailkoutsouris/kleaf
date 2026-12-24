// Invoices on the business file (ADR-0002): documents issued from customer
// sales (invoices, retail receipts and delivery notes) and credit notes against
// them, and the invoices of repair orders, vehicle sales and rentals. Each
// document is a snapshot of its source, numbered in its series
// (invoice_sequences) in the same write transaction as its History entry; the
// series number is unique, and a source has one live document. Nothing is
// emailed: the window saves the PDF and opens a mailto draft.
import { assertStatusChange } from "../lib/status-change";
import { and, eq, isNull } from "drizzle-orm";

import { pickWording } from "../../../src/shared/tax-engine";
import { buildIssuerSnapshot, documentKindTraits, documentTitle, ISSUER_DETAILS, missingIssuerDetails, saleDocumentKind, SOURCE_PAYMENT_METHOD, type BusinessDocumentKind, type DeliveryDetails, type PartySnapshot, type SourceDetail, type InvoiceDocumentKind, type IssuerProfile } from "../../../src/shared/business-documents";
import { documentWording, lineName, type DocumentWording } from "../../../src/shared/document-wording";
import type { Language } from "../../../src/shared/i18n-core";
import { isEnumValue } from "../../../src/shared/vocabulary";
import { DELIVERY_MACHINE, DELIVERY_PURPOSES, type InvoiceSourceType, type PaymentMethod, type SaleSourceType } from "../../../src/shared/vocabularies";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { HttpError, RpcError } from "../lib/rpc-error";

import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { buildCustomerSnapshot, businessDocumentLanguage, calculateTotals, moneyOrZero, saleDocumentLines, taxedLine, type LineSnapshot } from "../local/documents";
import { assertCreditable, assertStillCredits, isCredited } from "../local/credit-notes";
import { runMutation } from "../local/mutations";
import { returnLines } from "../local/sale-returns";
import { customers, customerSales, invoices, repairOrders, saleReturns, vehicles, type Customer, type CustomerSale, type Invoice, rentalAgreements, vehicleSalesListings, createStamp } from "../local/schema";
import { findProfile } from "./businessProfile";
import { loadSaleLines } from "./customerSales";
import { allocateDocumentNumber, readDocumentSettings } from "./documentSeries";
import { chargedDays, returnRental } from "./rentalAgreements";
import { invoiceRepairOrder, listLineItems, repairLineUnit, type RepairOrderItem } from "./repairOrders";
import { readSettings } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler as RpcHandler, type LocalSession, type RpcTable } from "./types";
import type { RpcParsedArgs } from "../../../src/shared/rpc-schemas";
import { sellListing } from "./vehicleSalesListings";
import { vehicleHeadline } from "../../../src/shared/vehicle-label";
import { roundMoney, roundQuantity } from "../../../src/shared/rounding";
import { dateInTimeZone, isCalendarDate } from "../../../src/shared/business-dates";
import { assertVersion, findByPublicId, findLive, recordNotFound, requireRecord, softDelete, updateVersioned, versionConflict, withId, type RecordKind } from "../local/entity-store";
import { DEFAULT_UNIT, type UnitCode } from "../../../src/shared/units";
import { formatAddress } from "../../../src/shared/address";

/** A given date ("YYYY-MM-DD", or the date part of a date and time), else `today` in the business time zone. */
const normalizeDate = (v: string | null | undefined, today: string) => { const n = toOptionalString(v); return n ? n.split("T")[0] || n : today; };

/** A document's fixed wording in its language, apart from the title (src/shared/document-wording.ts). */
function documentLabels(language: Language) {
  const { labels, paymentMethods } = documentWording(language);
  return { ...labels, paymentMethods };
}

/**
 * A document's wording: its title from the business file's document titles and
 * its registry number's label from the business registry it names (both copied
 * from the country preset), in its language or else the preset's own; the rest
 * in its language.
 */
async function buildLabels(db: Db, language: Language, kind: BusinessDocumentKind) {
  const { titles } = await readDocumentSettings(db);
  const registry = (await readSettings(db)).businessRegistry?.number.label;
  return {
    ...documentLabels(language),
    title: documentTitle(titles, kind, language),
    ...(registry && { registryNumber: pickWording(registry, language) }),
  };
}

/**
 * A document is issued in its source's currency (the business currency the
 * record was made in), else the business currency.
 */
async function loadCurrency(db: Db, recorded?: string | null) {
  return recorded ?? (await readSettings(db)).currency;
}

/** The document a source has now; a cancelled one stays in its series and leaves room for another. */
async function findActiveInvoiceBySource(db: Db, sourceType: InvoiceSourceType, sourceId: string) {
  const rows = await db.select().from(invoices).where(
    and(eq(invoices.sourceType, sourceType), eq(invoices.sourceId, sourceId)),
  );
  return rows.filter((r) => r.deletedAt == null && r.cancelledAt == null).sort((l, r) => r.createdAt - l.createdAt)[0] ?? null;
}

/** A live customer sale with its live lines and live customer, or 404. */
async function loadSale(db: Db, salePublicId: string, expectedVersion: number | undefined) {
  const sale = await findLive(db, customerSales, salePublicId);
  if (!sale) throw recordNotFound("customer_sale");
  assertVersion(sale, expectedVersion);
  const items = await loadSaleLines(db, sale.publicId);
  const customer: Customer | null = await findLive(db, customers, sale.customerId);
  return { sale, items, customer };
}

/**
 * What the document of a vehicle sale or a rental takes from the sale it recorded, as that sale stands now: a
 * corrected one has another customer, date, payment, price or more lines. `own` words the vehicle's line, the one
 * of no catalog item.
 */
async function recordedSale(db: Db, salePublicId: string | null, language: Language, own: (line: LineSnapshot) => Partial<LineSnapshot>) {
  const { sale, items, customer } = await loadSale(db, String(salePublicId), undefined);
  const lineItems = saleDocumentLines(sale, items, language).map((line, index) => (items[index]!.productServiceId ? line : { ...line, ...own(line) }));
  return { customer, lineItems, issueDate: sale.saleDate, paymentMethod: sale.paymentMethod, totalOverride: sale.amount ?? undefined };
}

interface BuildArgs {
  session: LocalSession;
  sourceType: InvoiceSourceType;
  sourceId: string;
  sourceSaleId?: string;
  documentKind: InvoiceDocumentKind;
  /** Any value; documentLanguage settles it. Source labels in any document language are written in it. */
  language?: unknown;
  issueDate?: string | null;
  dueDate?: string | null;
  currency: string;
  paymentMethod?: PaymentMethod;
  customer: Customer | null;
  lineItems: LineSnapshot[];
  sourceMetadata?: SourceDetail[];
  notes?: string | null;
  totalOverride?: number;
  /** A discount on the whole document (a repair order's), after the lines'. */
  extraDiscountAmount?: number;
  clientMutationId?: string;
  /** Credit notes: publicId of the credited invoice. */
  relatedInvoiceId?: string;
  /** Credit notes copy the ORIGINAL document's customer snapshot verbatim
   *  (snapshot semantics — the counterparty as invoiced, not as edited since). */
  customerSnapshotOverride?: PartySnapshot;
  /** Delivery notes: transport data (plate, addresses, purpose, dispatch). */
  deliveryDetails?: DeliveryDetails;
  /** Saved unnumbered, without issuer details, for the owner to issue later. */
  draft?: boolean;
}

/**
 * The business profile, refused while it lacks a detail an issued document
 * prints: the name, address, city and postal code, and the tax ID where the
 * business country has one (its preset's tax-ID format, in settings).
 */
export async function requireIssuer(db: Db) {
  const profile: IssuerProfile = (await findProfile(db)) ?? {};
  const { hasTaxId, country, notice } = await readDocumentSettings(db);
  const missing = missingIssuerDetails(profile, hasTaxId);
  if (missing.length > 0) {
    throw new RpcError({
      status: 409,
      code: "BUSINESS_PROFILE_INCOMPLETE",
      message: "Fill in the business profile before issuing: {{fields}}",
      params: { fields: missing.map((field) => ISSUER_DETAILS[field]).join(", ") },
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
  const existing = await findActiveInvoiceBySource(db, args.sourceType, args.sourceId);
  if (existing) return withId(existing);

  const now = Date.now();
  const language = await businessDocumentLanguage(db, args.language);
  const totals = {
    ...calculateTotals(args.lineItems, { totalOverride: args.totalOverride, extraDiscountAmount: args.extraDiscountAmount, currency: args.currency }),
    currency: args.currency,
  };
  const publicId = allocatePublicId(db, "invoices");
  const issueDate = normalizeDate(args.issueDate, args.session.today);
  // A draft shows the notice it would be issued with now; issuing takes it again.
  const issue = args.draft
    ? { issuerSnapshot: {}, notice: (await readDocumentSettings(db)).notice }
    : await issueFields(db, args.documentKind, issueDate);
  const labels = await buildLabels(db, language, args.documentKind);
  await db.insert(invoices).values({
    publicId,
    ...issue,
    ...createStamp(now),
    sourceType: args.sourceType,
    sourceId: args.sourceId,
    sourceSaleId: args.sourceSaleId,
    documentKind: args.documentKind,
    relatedInvoiceId: args.relatedInvoiceId,
    language,
    issueDate,
    dueDate: toOptionalString(args.dueDate),
    currency: args.currency,
    paymentMethod: args.paymentMethod,
    customerSnapshot: args.customerSnapshotOverride ?? buildCustomerSnapshot(args.customer, documentWording(language).source.walkInCustomer),
    lineItems: args.lineItems,
    totals,
    labels,
    sourceMetadata: args.sourceMetadata,
    notes: toOptionalString(args.notes),
    deliveryDetails: args.deliveryDetails,
  });
  const created = (await findByPublicId(db, invoices, publicId))!;
  await logEntityActivity(
    { db, session: args.session, args: { clientMutationId: args.clientMutationId } },
    { action: "create", entityType: "invoice", before: null, after: created },
  );
  return withId(created);
}

/** A document mutation's receipt: the document. */
const issued = (result: ReturnType<typeof withId<Invoice>>) => ({
  result,
});

/** A version-checked update of one live document, logged to History. */
async function updateInvoice(db: Db, session: LocalSession, args: Record<string, any>, inv: Invoice, expectedVersion: number | undefined, set: Partial<Invoice>) {
  const updated = await updateVersioned(db, invoices, inv, expectedVersion, set);
  await logEntityActivity({ db, session, args }, { action: "update", entityType: "invoice", before: inv, after: updated });
  return updated;
}

const listInvoices = defineHandler("invoices.listInvoices", async ({ db }) => {
  const rows = await db.select().from(invoices);
  return rows
    .filter((r) => r.deletedAt == null)
    .sort((l, r) => (r.issueDate ?? "").localeCompare(l.issueDate ?? "") || r.createdAt - l.createdAt)
    .map(withId);
});

const getInvoice = defineHandler("invoices.getInvoice", async ({ db, args }) => {
  const inv = await findByPublicId(db, invoices, args.id);
  return inv && inv.deletedAt == null ? withId(inv) : null;
});

const deleteInvoice = defineHandler("invoices.deleteInvoice", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, invoices, { id: args.id, expectedVersion, entityType: "invoice" });
    return { result: { success: true } };
  }));

const updateInvoiceLanguage = defineHandler("invoices.updateInvoiceLanguage", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const inv = await requireRecord(tx, invoices, args.id, "invoice", expectedVersion);
    const language = await businessDocumentLanguage(tx, args.language);
    const updated = await updateInvoice(tx, session, args, inv, expectedVersion, {
      language,
      labels: await buildLabels(tx, language, inv.documentKind),
      // Source details are keys, worded when shown; a walk-in customer's name is re-worded here.
      // Line text built from the wording when a document is made (an unnamed sale line's "Item", a
      // repair line's "Repair work", the rental prefix, the VIN note) stays in the language it was
      // made in: re-wording it needs lines to keep a wording key, which they do not yet.
      ...(inv.customerSnapshot.walkIn ? { customerSnapshot: { ...inv.customerSnapshot, name: documentWording(language).source.walkInCustomer } } : {}),
    });
    return issued(withId(updated));
  }));

/** Which document label names each record a sale can come from (customer_sales.source_type). */
const SALE_SOURCE_LABEL = {
  quote: "quoteId", repair_order: "repairOrderId", rental_agreement: "rentalId", vehicle_sales_listing: "listingId",
} as const satisfies Record<SaleSourceType, keyof DocumentWording["source"]>;

/** A source detail by its wording key, or none when the record has no value for it. */
const detail = (key: SourceDetail["key"], value: string | null | undefined): SourceDetail[] => (value ? [{ key, value }] : []);

/** A sale's source details on its document: its id, and the record that made it, if one did. */
function saleSourceMetadata(sale: { publicId: string; sourceType: SaleSourceType | null; sourceId: string | null }): SourceDetail[] {
  const from = sale.sourceType && sale.sourceId ? SALE_SOURCE_LABEL[sale.sourceType] : undefined;
  return [...detail("saleId", sale.publicId), ...(from ? detail(from, sale.sourceId) : [])];
}

/** What a source record puts on its document; sourceInvoice adds the rest. */
interface SourceDocument {
  sourceId: string;
  /** The sale the record recorded: the document is in its currency. */
  salePublicId: string | null | undefined;
  documentKind: InvoiceDocumentKind;
  issueDate?: string | null;
  paymentMethod?: PaymentMethod;
  customer: Customer | null;
  lineItems: LineSnapshot[];
  sourceMetadata: SourceDetail[];
  notes?: string | null;
  totalOverride?: number;
  extraDiscountAmount?: number;
}

type SourceInvoiceRpc =
  | "invoices.createCustomerSaleInvoice"
  | "invoices.createRepairOrderInvoice"
  | "invoices.createVehicleSaleInvoice"
  | "invoices.createVehicleRentalInvoice";

/**
 * The invoice handler of one kind of source record. A repeat (or a second
 * call) gives the source's live document; otherwise `build` loads the record
 * (its 404 and version check are its own), records its sale when it has none
 * yet, and says what the document carries. The document is in the currency of
 * the sale the record recorded, never the business currency of today.
 */
function sourceInvoice<Name extends SourceInvoiceRpc>(
  name: Name,
  sourceType: InvoiceSourceType,
  kind: RecordKind,
  build: (ctx: { tx: Db; session: LocalSession; args: RpcParsedArgs<Name>; id: string; expectedVersion: number | undefined; language: Language }) => Promise<SourceDocument>,
) {
  return defineHandler(name, async ({ pool, session, args }) => {
    const shared = args as { id?: unknown; language?: unknown; draft?: boolean | null; dueDate?: string | null; clientMutationId?: string };
    const id = safeNormalizePublicId(shared.id);
    if (!id) throw recordNotFound(kind);
    return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
      const active = await findActiveInvoiceBySource(tx, sourceType, id);
      if (active) return issued(withId(active));
      const language = await businessDocumentLanguage(tx, shared.language);
      const doc = await build({ tx, session, args, id, expectedVersion, language });
      const sale = doc.salePublicId ? await findLive(tx, customerSales, doc.salePublicId) : null;
      const result = await insertInvoiceSnapshot(tx, {
        ...doc,
        session,
        draft: shared.draft === true,
        sourceType,
        sourceSaleId: doc.salePublicId ?? undefined,
        language,
        dueDate: shared.dueDate,
        currency: await loadCurrency(tx, sale?.currency),
        clientMutationId: shared.clientMutationId,
      });
      return issued(result);
    });
  });
}

const createCustomerSaleInvoice = sourceInvoice(
  "invoices.createCustomerSaleInvoice",
  "customer_sale",
  "customer_sale",
  async ({ tx, args, id, expectedVersion, language }) => {
    const { sale, items, customer } = await loadSale(tx, id, expectedVersion);
    const lines = saleDocumentLines(sale, items, language);
    return {
      sourceId: sale.publicId, salePublicId: sale.publicId,
      documentKind: args.kind ?? saleDocumentKind(customer),
      issueDate: args.issueDate ?? sale.saleDate ?? undefined, paymentMethod: sale.paymentMethod,
      customer, lineItems: lines,
      sourceMetadata: saleSourceMetadata(sale),
      notes: args.notes ?? sale.notes ?? undefined,
      totalOverride: sale.amount ?? calculateTotals(lines, { currency: sale.currency }).grossAmount,
    };
  },
);

/**
 * Invoicing a repair order, listing or rental that is not closed yet closes it,
 * so it takes the version the source was read at, like any change; a document
 * of one already closed changes nothing on it.
 */
function assertSourceVersion(source: { publicId: string; version: number; deletedAt: number | null; customerSaleId: string | null }, expectedVersion: number | undefined) {
  if (!source.customerSaleId && expectedVersion == null) throw versionConflict(source);
  assertVersion(source, expectedVersion);
}

/** A live repair order with its live lines, vehicle and customer, or 404. */
async function loadRepairOrderSource(db: Db, publicId: string) {
  const ro = await findLive(db, repairOrders, publicId);
  if (!ro) throw recordNotFound("repair_order");
  const items = await listLineItems(db, ro.publicId);
  const vehicle = await findLive(db, vehicles, ro.vehicleId);
  const customer: Customer | null = await findLive(db, customers, ro.customerId);
  return { repairOrder: ro, vehicle, customer, items };
}

function repairLine(item: RepairOrderItem, language: Language): LineSnapshot {
  const line = {
    id: item.publicId, description: lineName([item.description, item.notes], documentWording(language), "repair_order"),
    quantity: item.quantity ?? 1, unit: repairLineUnit(item),
    unitPrice: item.unitPrice ?? 0, discountAmount: item.discountAmount ?? 0, notes: item.notes ?? undefined,
  };
  return taxedLine(line, item);
}

const createRepairOrderInvoice = sourceInvoice(
  "invoices.createRepairOrderInvoice",
  "vehicle_repair_order",
  "repair_order",
  async ({ tx, session, args, id, expectedVersion, language }) => {
    const source = await loadRepairOrderSource(tx, id);
    assertSourceVersion(source.repairOrder, expectedVersion);
    if (!source.customer) throw new HttpError(409, "Repair order must have a customer to invoice");
    const paymentMethod = (args.paymentMethod ?? SOURCE_PAYMENT_METHOD.vehicle_repair_order) as PaymentMethod;
    const issueDate = normalizeDate(args.issueDate ?? source.repairOrder.closedAt ?? undefined, session.today);
    const repairOrder = await invoiceRepairOrder({ db: tx, session, args }, {
      ro: source.repairOrder, items: source.items, customerId: source.customer.publicId, paymentMethod, saleDate: issueDate,
    });
    const lines = source.items.map((item) => repairLine(item, language));
    return {
      sourceId: repairOrder.publicId, salePublicId: repairOrder.customerSaleId,
      documentKind: args.kind ?? saleDocumentKind(source.customer),
      issueDate, paymentMethod,
      customer: source.customer, lineItems: lines,
      sourceMetadata: [
        ...detail("repairOrderId", repairOrder.publicId),
        ...detail("vehicle", vehicleHeadline(source.vehicle)),
        ...detail("vin", source.vehicle?.vin),
        ...detail("plate", source.vehicle?.licensePlate),
      ],
      notes: args.notes ?? repairOrder.notes ?? undefined,
      totalOverride: repairOrder.totalAmount ?? calculateTotals(lines, { currency: repairOrder.currency }).grossAmount,
      extraDiscountAmount: repairOrder.discountAmount ?? 0,
    };
  },
);

/** A listing's invoice: sells the vehicle first when the listing is not sold yet, then issues its document. */
const createVehicleSaleInvoice = sourceInvoice(
  "invoices.createVehicleSaleInvoice",
  "vehicle_sale_listing",
  "vehicle_sales_listing",
  async ({ tx, session, args, id, expectedVersion, language }) => {
    let listing = await findByPublicId(tx, vehicleSalesListings, id);
    if (!listing || listing.deletedAt != null) throw recordNotFound("vehicle_sales_listing");
    assertSourceVersion(listing, expectedVersion);
    const vehicle = await findLive(tx, vehicles, listing.vehicleId);
    if (!vehicle) throw recordNotFound("vehicle");
    const paymentMethod = (args.paymentMethod ?? SOURCE_PAYMENT_METHOD.vehicle_sale_listing) as PaymentMethod;
    if (!listing.customerSaleId) {
      if (!args.soldToCustomerId || typeof args.soldPrice !== "number") throw new HttpError(409, "Customer and sold price are required to invoice this listing");
      const buyer = await findLive(tx, customers, args.soldToCustomerId);
      if (!buyer) throw recordNotFound("customer");
      listing = await sellListing(tx, session, args, {
        listing, vehicle, customer: buyer, paymentMethod,
        soldPrice: args.soldPrice, soldAt: normalizeDate(args.soldAt ?? args.issueDate, session.today),
      });
    }
    const w = documentWording(language).source;
    const listingId = listing.publicId;
    const sold = await recordedSale(tx, listing.customerSaleId, language, () => ({
      id: listingId, description: vehicleHeadline(vehicle) || vehicle.licensePlate || w.vehicle, unit: "vehicle" satisfies UnitCode,
      notes: vehicle.vin ? `${w.vin}: ${vehicle.vin}` : undefined,
    }));
    return {
      ...sold,
      sourceId: listing.publicId, salePublicId: listing.customerSaleId,
      documentKind: args.kind ?? saleDocumentKind(sold.customer),
      issueDate: args.issueDate ?? sold.issueDate, paymentMethod: args.paymentMethod ?? sold.paymentMethod,
      sourceMetadata: [
        ...detail("listingId", listing.publicId),
        ...detail("vehicle", vehicleHeadline(vehicle)),
        ...detail("vin", vehicle.vin),
        ...detail("plate", vehicle.licensePlate),
      ],
      notes: args.notes ?? listing.description ?? undefined,
    };
  },
);

/** A rental's invoice: closes the rental first when it is not completed yet, then issues its document by the days rented. */
const createVehicleRentalInvoice = sourceInvoice(
  "invoices.createVehicleRentalInvoice",
  "vehicle_rental",
  "rental_agreement",
  async ({ tx, session, args, id, expectedVersion, language }) => {
    let rental = await findByPublicId(tx, rentalAgreements, id);
    if (!rental || rental.deletedAt != null) throw recordNotFound("rental_agreement");
    assertSourceVersion(rental, expectedVersion);
    const vehicle = await findLive(tx, vehicles, rental.vehicleId);
    if (!vehicle) throw recordNotFound("vehicle");
    const customer = rental.customerId ? await findLive(tx, customers, rental.customerId) : null;
    if (!customer) throw new HttpError(409, "Rental agreement must have a customer");
    const paymentMethod = (args.paymentMethod ?? SOURCE_PAYMENT_METHOD.vehicle_rental) as PaymentMethod;
    if (!rental.customerSaleId) {
      if (!toOptionalString(args.actualReturnAt)) throw new HttpError(409, "Actual return date is required to invoice this rental");
      rental = await returnRental(tx, session, args, {
        rental, vehicle, customer, paymentMethod,
        actualReturnAt: String(args.actualReturnAt), returnMileage: args.returnMileage ?? undefined,
        finalAmount: args.finalAmount ?? undefined, damageNotes: args.damageNotes,
      });
    }
    const { publicId: rentalId, currency, damageNotes } = rental;
    const rentalDays = chargedDays(rental);
    const dailyRate = rental.dailyRate ?? 0;
    const w = documentWording(language).source;
    const rented = await recordedSale(tx, rental.customerSaleId, language, ({ quantity, unitPrice }) => {
      const charged = roundMoney(quantity * unitPrice, currency);
      return {
        id: rentalId, description: `${w.rental} · ${vehicleHeadline(vehicle) || vehicle?.licensePlate || w.vehicle}`,
        quantity: rentalDays, unit: "day" satisfies UnitCode,
        // The day rate as agreed, unless a final amount replaced days times rate on return, or a correction of the sale did.
        unitPrice: roundMoney(rentalDays * dailyRate, currency) === charged ? dailyRate : moneyOrZero(charged / rentalDays, currency),
        notes: damageNotes ?? undefined,
      };
    });
    const timeZone = session.timeZone;
    const returnedAt = rental.actualReturnAt ?? rental.expectedReturnAt;
    return {
      ...rented,
      sourceId: rental.publicId, salePublicId: rental.customerSaleId,
      documentKind: args.kind ?? saleDocumentKind(rented.customer),
      issueDate: args.issueDate ?? rented.issueDate, paymentMethod: args.paymentMethod ?? rented.paymentMethod,
      sourceMetadata: [
        ...detail("rentalId", rental.publicId),
        ...detail("vehicle", vehicleHeadline(vehicle)),
        // Stored as raw business dates ("2026-03-02/2026-03-05"); the document formats them in its own locale.
        ...detail("rentalPeriod", [rental.pickupAt, returnedAt].map((at) => (!at || isCalendarDate(at) ? (at ?? "") : dateInTimeZone(timeZone, new Date(at)))).join("/")),
        ...detail("pickupMileage", rental.pickupMileage == null ? null : String(rental.pickupMileage)),
        ...detail("returnMileage", rental.returnMileage == null ? null : String(rental.returnMileage)),
      ],
      notes: args.notes ?? rental.notes ?? undefined,
    };
  },
);

/** The issued invoice or receipt of a sale that a credit note for returned items can credit: none once all of it is credited. */
export async function creditableDocument(db: Db, sale: Pick<CustomerSale, "publicId">): Promise<Invoice | null> {
  const documents = db.select().from(invoices).where(and(eq(invoices.sourceSaleId, sale.publicId), isNull(invoices.deletedAt), isNull(invoices.cancelledAt))).all();
  return documents.find((one) => documentKindTraits(one.documentKind).creditable && one.documentNumber != null && !isCredited(db, one)) ?? null;
}

/** What a credit note for one return of the sale `original` was issued for says: the lines that came back, at what the customer was credited. */
async function returnedPart(db: Db, original: Invoice, returnId: string, language: Language) {
  const row = await findLive(db, saleReturns, returnId);
  if (!row || row.customerSaleId !== original.sourceSaleId) throw recordNotFound("sale_return", returnId);
  const { sale, items } = await loadSale(db, row.customerSaleId, undefined);
  const lineItems = returnLines(db, [row]).flatMap(({ customerSaleItemId, quantity, lineTotal, netAmount, taxAmount, taxes }) => {
    const sold = items.find((item) => item.publicId === customerSaleItemId);
    if (!sold) return [];
    const part = quantity / (sold.quantity ?? 1);
    const [line] = saleDocumentLines(sale, [{ ...sold, quantity, lineTotal, netAmount, taxAmount, taxes, discountAmount: roundMoney((sold.discountAmount ?? 0) * part, original.currency) }], language);
    // Worded as the credited document words it. A rental's own line is there by the rental, in days.
    const invoiced = original.lineItems.find((one) => one.id === sold.publicId || one.id === sold.sourceLineId);
    const rental = sale.sourceType === "rental_agreement" && !sold.productServiceId ? original.lineItems.find((one) => one.id === sale.sourceId) : undefined;
    if (rental) return [{ ...line!, description: rental.description, unit: rental.unit, unitPrice: rental.unitPrice, quantity: roundQuantity(rental.quantity * part) }];
    return [{ ...line!, description: invoiced?.description ?? line!.description }];
  });
  // Never dated before the document it credits.
  const issueDate = row.returnDate > original.issueDate ? row.returnDate : original.issueDate;
  return { sourceId: row.publicId, issueDate, paymentMethod: row.refundMethod ?? undefined, lineItems, totalOverride: row.amount };
}

/**
 * A credit note against an issued document, in the credit note series: of all
 * of it, once, or with `returnId` of what came back in that return, once per
 * return. It references the document (relatedInvoiceId); the kind conveys
 * direction, so amounts stay positive.
 */
const createCreditNote = defineHandler("invoices.createCreditNote", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    // Crediting reads the original without changing it: a version is checked only when sent.
    const original = await findLive(tx, invoices, args.id);
    if (!original) throw recordNotFound("invoice");
    assertVersion(original, expectedVersion);
    if (!documentKindTraits(original.documentKind).creditable) throw new HttpError(409, "Only an invoice or a receipt can be credited.");
    if (original.cancelledAt != null) throw new HttpError(409, "Cancelled documents cannot be credited");
    if (original.documentNumber == null) throw new HttpError(409, "Issue the document before crediting it");
    const sourceType = args.returnId ? ("sale_return" as const) : ("invoice_credit" as const);
    const existing = await findActiveInvoiceBySource(tx, sourceType, args.returnId ? normalizePublicId(args.returnId) : original.publicId);
    if (existing) return issued(withId(existing));
    const language = await businessDocumentLanguage(tx, args.language ?? original.language);
    const credited = args.returnId
      ? await returnedPart(tx, original, args.returnId, language)
      : {
          sourceId: original.publicId, issueDate: undefined, paymentMethod: original.paymentMethod ?? undefined, lineItems: original.lineItems,
          totalOverride: original.totals?.grossAmount ?? calculateTotals(original.lineItems, { currency: original.currency }).grossAmount,
        };
    assertCreditable(tx, original, { all: !args.returnId, amount: credited.totalOverride });
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      ...credited,
      sourceType,
      documentKind: "credit_note",
      relatedInvoiceId: original.publicId,
      customerSnapshotOverride: original.customerSnapshot,
      customer: null,
      language,
      issueDate: args.issueDate ?? credited.issueDate,
      currency: original.currency,
      sourceMetadata: detail("creditsDocument", original.documentNumber ?? original.publicId),
      notes: args.notes,
      clientMutationId: args.clientMutationId,
    });
    return issued(result);
  }));

/**
 * A delivery note: a transport document in the delivery note series, issued
 * before goods move, from a customer sale. Lines carry quantities
 * only (no money). One active delivery note per sale. Transport data lives
 * in deliveryDetails; status lifecycle issued → in_transit → delivered.
 */
const createDeliveryNote = defineHandler("invoices.createDeliveryNote", async ({ pool, session, args }) => {
  const saleNorm = safeNormalizePublicId(args.id);
  if (!saleNorm) throw recordNotFound("customer_sale");
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const existing = await findActiveInvoiceBySource(tx, "customer_sale_delivery", saleNorm);
    if (existing) return issued(withId(existing));
    const { sale, items, customer } = await loadSale(tx, saleNorm, expectedVersion);
    const currency = await loadCurrency(tx, sale.currency);
    const org: IssuerProfile = (await findProfile(tx)) ?? {};
    const language = await businessDocumentLanguage(tx, args.language);
    // A delivery note is unpriced: its lines carry no money and no taxes.
    const lines: LineSnapshot[] = items.map((item) => ({
      id: item.publicId,
      description: lineName([item.name, item.notes], documentWording(language), sale.sourceType),
      quantity: Number(item.quantity),
      unit: item.unitLabel ?? DEFAULT_UNIT,
      unitPrice: 0, discountAmount: 0, vatRate: 0, netAmount: 0, vatAmount: 0, grossAmount: 0, taxGroupId: null, taxes: [],
    }));
    const purpose = isEnumValue(DELIVERY_PURPOSES, args.purpose) ? args.purpose : "sale";
    const defaultLoading = formatAddress({ address: org.address, postalCode: org.postalCode, city: org.city, region: org.region });
    const defaultUnloading = formatAddress({ address: customer?.address, postalCode: customer?.postalCode, city: customer?.city, region: customer?.region });
    const result = await insertInvoiceSnapshot(tx, {
      session, draft: args.draft === true,
      sourceType: "customer_sale_delivery", sourceId: sale.publicId, sourceSaleId: sale.publicId,
      documentKind: "delivery_note", language,
      issueDate: args.issueDate ?? sale.saleDate ?? undefined, currency, customer,
      lineItems: lines,
      sourceMetadata: detail("saleId", sale.publicId),
      notes: args.notes ?? undefined, totalOverride: 0,
      deliveryDetails: {
        vehiclePlate: toOptionalString(args.vehiclePlate) ?? null,
        loadingAddress: toOptionalString(args.loadingAddress) ?? (defaultLoading || null),
        unloadingAddress: toOptionalString(args.unloadingAddress) ?? (defaultUnloading || null),
        purpose,
        dispatchDate: normalizeDate(args.dispatchDate ?? args.issueDate, session.today),
        dispatchTime: toOptionalString(args.dispatchTime) ?? null,
        status: "issued",
        deliveredAt: null,
      },
      clientMutationId: args.clientMutationId,
    });
    return issued(result);
  });
});

/** Issues a draft: numbers it in its kind's series and copies the issuer details onto it. An issued document comes back unchanged. */
const issueInvoice = defineHandler("invoices.issueInvoice", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const inv = await requireRecord(tx, invoices, args.id, "invoice", expectedVersion);
    if (inv.documentNumber != null) return issued(withId(inv));
    if (inv.cancelledAt != null) throw new HttpError(409, "Cancelled documents cannot be issued");
    assertStillCredits(tx, inv.publicId);
    const fields = await issueFields(tx, inv.documentKind, inv.issueDate);
    return issued(withId(await updateInvoice(tx, session, args, inv, expectedVersion, fields)));
  }));

const updateDeliveryStatus = defineHandler("invoices.updateDeliveryStatus", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const inv = await requireRecord(tx, invoices, args.id, "invoice", expectedVersion);
    if (!documentKindTraits(inv.documentKind).tracksDelivery) throw new HttpError(409, "Only delivery notes carry a delivery status");
    if (inv.documentNumber == null) throw new HttpError(409, "Issue the delivery note before updating its delivery status");
    if (inv.cancelledAt != null) throw new HttpError(409, "Cancelled delivery notes cannot change delivery status");
    const current = inv.deliveryDetails ?? {};
    if (current.status === args.status) return issued(withId(inv));
    assertStatusChange(DELIVERY_MACHINE, current.status ?? "issued", args.status, "delivery note");
    const updated = await updateInvoice(tx, session, args, inv, expectedVersion, {
      deliveryDetails: { ...current, status: args.status, deliveredAt: args.status === "delivered" ? Date.now() : null },
    });
    return issued(withId(updated));
  }));

export const invoiceHandlers = {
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
} satisfies RpcTable<RpcHandler>;
