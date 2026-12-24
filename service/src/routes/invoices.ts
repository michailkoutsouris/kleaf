// Invoices on the business file (ADR-0002): documents issued from customer
// sales (invoices, retail receipts and delivery notes) and credit notes against
// them, and the invoices of repair orders, vehicle sales and rentals. Each
// document is a snapshot of its source, numbered in its series
// (invoice_sequences) in the same write transaction as its History entry; the
// series number is unique, a source has one live document, and a sale one live
// invoice or receipt whatever it was made from (../local/sale-documents.ts).
// Nothing is emailed: the window saves the PDF and opens a mailto draft.
import { assertStatusChange } from "../lib/status-change";
import { and, eq } from "drizzle-orm";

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
import { buildCustomerSnapshot, businessDocumentLanguage, calculateTotals, moneyOrZero, saleDocumentLines, type LineSnapshot } from "../local/documents";
import { assertCreditable, assertStillCredits, isCredited } from "../local/credit-notes";
import { runMutation } from "../local/mutations";
import { handOverRecords, saleDocuments } from "../local/sale-documents";
import { returnLines } from "../local/sale-returns";
import { customers, customerSales, invoices, repairOrders, saleReturns, vehicles, type Customer, type CustomerSale, type CustomerSaleItem, type Invoice, rentalAgreements, vehicleSalesListings, createStamp } from "../local/schema";
import { findProfile } from "./businessProfile";
import { loadSaleLines } from "./customerSales";
import { allocateDocumentNumber, readDocumentSettings } from "./documentSeries";
import { chargedDays, returnRental } from "./rentalAgreements";
import { invoiceRepairOrder, listLineItems } from "./repairOrders";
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
  /** What a draft copies of its sale, to see at issue whether that changed (takenFrom). */
  draftedFrom?: Invoice["draftedFrom"];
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
  if (existing) return existing;

  const now = Date.now();
  const language = await businessDocumentLanguage(db, args.language);
  const totals = {
    ...calculateTotals(args.lineItems, { totalOverride: args.totalOverride, currency: args.currency }),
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
    draftedFrom: args.draftedFrom,
  });
  const created = (await findByPublicId(db, invoices, publicId))!;
  await logEntityActivity(
    { db, session: args.session, args: { clientMutationId: args.clientMutationId } },
    { action: "create", entityType: "invoice", before: null, after: created },
  );
  return created;
}

/** A document as the window and agents see it, without what the service keeps for itself. */
const shown = ({ draftedFrom: _own, ...document }: Invoice) => withId(document);

/** A document mutation's receipt: the document. `existed` when it is the one the sale had, so that nobody is told it was made now. */
const issued = (document: Invoice, existed?: true) => ({ result: { ...shown(document), ...(existed && { existed }) } });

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
    .map(shown);
});

const getInvoice = defineHandler("invoices.getInvoice", async ({ db, args }) => {
  const inv = await findByPublicId(db, invoices, args.id);
  return inv && inv.deletedAt == null ? shown(inv) : null;
});

const deleteInvoice = defineHandler("invoices.deleteInvoice", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const { row } = await softDelete({ db: tx, session, args }, invoices, { id: args.id, expectedVersion, entityType: "invoice" });
    if (row.sourceSaleId) handOverRecords(tx, row.sourceSaleId);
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
    return issued(updated);
  }));

/** Which document label names each record a sale can come from (customer_sales.source_type). */
const SALE_SOURCE_LABEL = {
  quote: "quoteId", repair_order: "repairOrderId", rental_agreement: "rentalId", vehicle_sales_listing: "listingId",
} as const satisfies Record<SaleSourceType, keyof DocumentWording["source"]>;

/** A source detail by its wording key, or none when the record has no value for it. */
const detail = (key: SourceDetail["key"], value: string | null | undefined): SourceDetail[] => (value ? [{ key, value }] : []);

/** What the record a sale came from adds to its document. */
interface SaleOrigin {
  sourceMetadata: SourceDetail[];
  notes?: string | null;
  /** How the vehicle's own line reads, the one of no catalog item. */
  line?: (sold: LineSnapshot) => Partial<LineSnapshot>;
}

/**
 * The repair, rental or listing behind a sale, as its document words it. One deleted since, or whose vehicle was, is
 * still what was sold. A sale entered by hand or made from a quote says only which it is.
 */
async function saleOrigin(db: Db, session: LocalSession, sale: CustomerSale, language: Language): Promise<SaleOrigin> {
  const w = documentWording(language).source;
  const from = sale.sourceType && sale.sourceId ? detail(SALE_SOURCE_LABEL[sale.sourceType], sale.sourceId) : [];
  const vehicleOf = (record: { vehicleId: string }) => findByPublicId(db, vehicles, record.vehicleId);
  const order = sale.sourceType === "repair_order" ? await findByPublicId(db, repairOrders, sale.sourceId) : null;
  const listing = sale.sourceType === "vehicle_sales_listing" ? await findByPublicId(db, vehicleSalesListings, sale.sourceId) : null;
  const sold = order ?? listing;
  if (sold) {
    const vehicle = await vehicleOf(sold);
    return {
      sourceMetadata: [...from, ...detail("vehicle", vehicleHeadline(vehicle)), ...detail("vin", vehicle?.vin), ...detail("plate", vehicle?.licensePlate)],
      notes: order ? order.notes : listing!.description,
      line: listing ? () => ({
        id: listing.publicId, description: vehicleHeadline(vehicle) || vehicle?.licensePlate || w.vehicle, unit: "vehicle" satisfies UnitCode,
        notes: vehicle?.vin ? `${w.vin}: ${vehicle.vin}` : undefined,
      }) : undefined,
    };
  }
  const rental = sale.sourceType === "rental_agreement" ? await findByPublicId(db, rentalAgreements, sale.sourceId) : null;
  if (!rental) return { sourceMetadata: [...detail("saleId", sale.publicId), ...from] };
  const vehicle = await vehicleOf(rental);
  const { currency, damageNotes } = rental;
  const rentalDays = chargedDays(rental);
  const dailyRate = rental.dailyRate ?? 0;
  const returnedAt = rental.actualReturnAt ?? rental.expectedReturnAt;
  return {
    sourceMetadata: [
      ...from,
      ...detail("vehicle", vehicleHeadline(vehicle)),
      // Stored as raw business dates ("2026-03-02/2026-03-05"); the document formats them in its own locale.
      ...detail("rentalPeriod", [rental.pickupAt, returnedAt].map((at) => (!at || isCalendarDate(at) ? (at ?? "") : dateInTimeZone(session.timeZone, new Date(at)))).join("/")),
      ...detail("pickupMileage", rental.pickupMileage == null ? null : String(rental.pickupMileage)),
      ...detail("returnMileage", rental.returnMileage == null ? null : String(rental.returnMileage)),
    ],
    notes: rental.notes,
    line: ({ quantity, unitPrice }) => {
      const charged = roundMoney(quantity * unitPrice, currency);
      return {
        id: rental.publicId, description: `${w.rental} · ${vehicleHeadline(vehicle) || vehicle?.licensePlate || w.vehicle}`,
        quantity: rentalDays, unit: "day" satisfies UnitCode,
        // The day rate as agreed, unless a final amount replaced days times rate on return, or a correction of the sale did.
        unitPrice: roundMoney(rentalDays * dailyRate, currency) === charged ? dailyRate : moneyOrZero(charged / rentalDays, currency),
        notes: damageNotes ?? undefined,
      };
    },
  };
}

/** What a sale's document says by itself, before the person chooses anything. */
type SaleDocument = Required<Pick<BuildArgs, "customer" | "lineItems" | "issueDate" | "paymentMethod" | "notes" | "sourceMetadata" | "totalOverride" | "currency">>;

/**
 * A sale's document as the sale stands now, a corrected one with its new customer, date, payment, prices and lines,
 * and in the words and with the details of the record it came from. It is the same whether the document is made from
 * the sale or from that record, and in the currency of the sale, never the business currency of today.
 */
async function saleDocument(db: Db, session: LocalSession, salePublicId: string, language: Language): Promise<SaleDocument> {
  const { sale, items } = await loadSale(db, salePublicId, undefined);
  // Who bought it, deleted since or not, as the vehicle is still what was sold.
  const customer: Customer | null = await findByPublicId(db, customers, sale.customerId);
  const { sourceMetadata, notes, line } = await saleOrigin(db, session, sale, language);
  const lineItems = saleDocumentLines(sale, items, language).map((sold, index) => (line && !items[index]!.productServiceId ? { ...sold, ...line(sold) } : sold));
  return {
    customer, lineItems, sourceMetadata,
    issueDate: sale.saleDate, paymentMethod: sale.paymentMethod, notes: sale.notes ?? notes ?? null,
    totalOverride: sale.amount ?? calculateTotals(lineItems, { currency: sale.currency }).grossAmount,
    currency: await loadCurrency(db, sale.currency),
  };
}

/** The customer's details a document prints or uses: every one it copies but the phone. */
const detailsUsed = ({ phone: _unused, ...details }: PartySnapshot) => details;

/** What a document takes from its sale, for a draft to be compared by: no line's id, which nobody reads on it. */
const takenFrom = ({ customer, lineItems, ...rest }: SaleDocument) => ({
  ...rest,
  documentKind: saleDocumentKind(customer),
  customer: detailsUsed(buildCustomerSnapshot(customer, "")),
  lineItems: lineItems.map(({ id: _id, ...line }) => line),
});

type SourceInvoiceRpc =
  | "invoices.createCustomerSaleInvoice"
  | "invoices.createRepairOrderInvoice"
  | "invoices.createVehicleSaleInvoice"
  | "invoices.createVehicleRentalInvoice";

/**
 * The invoice handler of one kind of source record. `record` loads it (its 404
 * and version check are its own), records its sale when it has none yet, and
 * gives that sale's id; the document is the sale's (saleDocument), with what
 * the person chose over it.
 *
 * A sale has one invoice or receipt: once that has its number, making another
 * gives it back, whichever record is asked. A draft that waits (an agent's, or
 * the person's own) gives way to what the person makes now, issued or a draft
 * again, for they chose it. An agent is given what is there and replaces
 * nothing; its call is always a draft (`agentSends`).
 */
function sourceInvoice<Name extends SourceInvoiceRpc>(
  name: Name,
  sourceType: InvoiceSourceType,
  kind: RecordKind,
  record: (ctx: { tx: Db; session: LocalSession; args: RpcParsedArgs<Name>; id: string; expectedVersion: number | undefined }) => Promise<string | null>,
) {
  return defineHandler(name, async ({ pool, session, args }) => {
    const sent = args as RpcParsedArgs<"invoices.createCustomerSaleInvoice"> & { paymentMethod?: PaymentMethod | null };
    const id = safeNormalizePublicId(sent.id);
    if (!id) throw recordNotFound(kind);
    return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
      const stays = (document: Invoice | null | undefined): document is Invoice => document != null && (document.documentNumber != null || session.changeSource !== "desktop");
      const own = await findActiveInvoiceBySource(tx, sourceType, id);
      if (stays(own)) return issued(own, true);
      const saleId = String(await record({ tx, session, args, id, expectedVersion }));
      const there = saleDocuments(tx, saleId);
      if (stays(there[0])) return issued(there[0], true);
      for (const waits of there) await softDelete({ db: tx, session, args }, invoices, { id: waits.publicId, expectedVersion: undefined, entityType: "invoice" });

      const language = await businessDocumentLanguage(tx, sent.language);
      const doc = await saleDocument(tx, session, saleId, language);
      const chosen: Record<string, unknown> = { documentKind: sent.kind, issueDate: sent.issueDate, paymentMethod: sent.paymentMethod, notes: sent.notes };
      // What the person chose otherwise is theirs: the sale's own may change under it.
      const kept = Object.entries(takenFrom(doc)).filter(([field, value]) => (chosen[field] ?? value) === value);
      const result = await insertInvoiceSnapshot(tx, {
        ...doc,
        session,
        draft: sent.draft === true,
        draftedFrom: sent.draft === true ? { language, ...Object.fromEntries(kept) } : undefined,
        sourceType,
        sourceId: id,
        sourceSaleId: saleId,
        language,
        documentKind: sent.kind ?? saleDocumentKind(doc.customer),
        issueDate: sent.issueDate ?? doc.issueDate,
        paymentMethod: sent.paymentMethod ?? doc.paymentMethod,
        notes: sent.notes ?? doc.notes,
        dueDate: sent.dueDate,
        clientMutationId: sent.clientMutationId,
      });
      handOverRecords(tx, saleId);
      return issued(result);
    });
  });
}

const createCustomerSaleInvoice = sourceInvoice(
  "invoices.createCustomerSaleInvoice",
  "customer_sale",
  "customer_sale",
  async ({ tx, id, expectedVersion }) => (await loadSale(tx, id, expectedVersion)).sale.publicId,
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

/** A repair order's invoice: finishes the order and records its sale first when it was not invoiced before. */
const createRepairOrderInvoice = sourceInvoice(
  "invoices.createRepairOrderInvoice",
  "vehicle_repair_order",
  "repair_order",
  async ({ tx, session, args, id, expectedVersion }) => {
    const ro = await findLive(tx, repairOrders, id);
    if (!ro) throw recordNotFound("repair_order");
    assertSourceVersion(ro, expectedVersion);
    if (ro.customerSaleId) return ro.customerSaleId;
    const customer = await findLive(tx, customers, ro.customerId);
    if (!customer) throw new HttpError(409, "Repair order must have a customer to invoice");
    const { customerSaleId } = await invoiceRepairOrder({ db: tx, session, args }, {
      ro, items: await listLineItems(tx, ro.publicId), customerId: customer.publicId,
      paymentMethod: args.paymentMethod ?? SOURCE_PAYMENT_METHOD.vehicle_repair_order,
      saleDate: normalizeDate(args.issueDate ?? ro.closedAt, session.today),
    });
    return customerSaleId;
  },
);

/** A listing's invoice: sells the vehicle first when the listing is not sold yet, then issues its document. */
const createVehicleSaleInvoice = sourceInvoice(
  "invoices.createVehicleSaleInvoice",
  "vehicle_sale_listing",
  "vehicle_sales_listing",
  async ({ tx, session, args, id, expectedVersion }) => {
    const listing = await findLive(tx, vehicleSalesListings, id);
    if (!listing) throw recordNotFound("vehicle_sales_listing");
    assertSourceVersion(listing, expectedVersion);
    if (listing.customerSaleId) return listing.customerSaleId;
    const vehicle = await findLive(tx, vehicles, listing.vehicleId);
    if (!vehicle) throw recordNotFound("vehicle");
    if (!args.soldToCustomerId || typeof args.soldPrice !== "number") throw new HttpError(409, "Customer and sold price are required to invoice this listing");
    const buyer = await findLive(tx, customers, args.soldToCustomerId);
    if (!buyer) throw recordNotFound("customer");
    const { customerSaleId } = await sellListing(tx, session, args, {
      listing, vehicle, customer: buyer, paymentMethod: args.paymentMethod ?? SOURCE_PAYMENT_METHOD.vehicle_sale_listing,
      soldPrice: args.soldPrice, soldAt: normalizeDate(args.soldAt ?? args.issueDate, session.today),
    });
    return customerSaleId;
  },
);

/** A rental's invoice: closes the rental first when it is not completed yet, then issues its document by the days rented. */
const createVehicleRentalInvoice = sourceInvoice(
  "invoices.createVehicleRentalInvoice",
  "vehicle_rental",
  "rental_agreement",
  async ({ tx, session, args, id, expectedVersion }) => {
    const rental = await findLive(tx, rentalAgreements, id);
    if (!rental) throw recordNotFound("rental_agreement");
    assertSourceVersion(rental, expectedVersion);
    if (rental.customerSaleId) return rental.customerSaleId;
    const vehicle = await findLive(tx, vehicles, rental.vehicleId);
    if (!vehicle) throw recordNotFound("vehicle");
    const customer = await findLive(tx, customers, rental.customerId);
    if (!customer) throw new HttpError(409, "Rental agreement must have a customer");
    if (!toOptionalString(args.actualReturnAt)) throw new HttpError(409, "Actual return date is required to invoice this rental");
    const { customerSaleId } = await returnRental(tx, session, args, {
      rental, vehicle, customer, paymentMethod: args.paymentMethod ?? SOURCE_PAYMENT_METHOD.vehicle_rental,
      actualReturnAt: String(args.actualReturnAt), returnMileage: args.returnMileage ?? undefined,
      finalAmount: args.finalAmount ?? undefined, damageNotes: args.damageNotes,
    });
    return customerSaleId;
  },
);

/** The issued invoice or receipt of a sale that a credit note for returned items can credit: none once all of it is credited. */
export async function creditableDocument(db: Db, sale: Pick<CustomerSale, "publicId">): Promise<Invoice | null> {
  return saleDocuments(db, sale.publicId).find((one) => one.documentNumber != null && !isCredited(db, one)) ?? null;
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
    if (existing) return issued(existing);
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
    if (existing) return issued(existing);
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

/**
 * Whether a draft's line still says what the sale's says. Lines of no catalog item (a repair's part, a rental's
 * vehicle) are worded by the record that made the sale, and only their amounts can be corrected.
 */
const sameLine = (sale: CustomerSale, sold: CustomerSaleItem, line: LineSnapshot | undefined) =>
  line !== undefined &&
  sold.lineTotal === line.grossAmount && sold.netAmount === line.netAmount && sold.taxAmount === line.vatAmount &&
  (sold.taxGroupId ?? null) === (line.taxGroupId ?? null) &&
  // A rental's own line is written in days, a sold vehicle's with its VIN.
  ((!sold.productServiceId && (sale.sourceType === "rental_agreement" || sale.sourceType === "vehicle_sales_listing")) ||
    (sold.quantity === line.quantity && moneyOrZero(sold.unitPrice ?? 0, sale.currency) === line.unitPrice)) &&
  (!sold.productServiceId || !sold.name?.trim() || sold.name === line.description);

/** Whether a sale's own draft has its line as the sale does in the rest too: a repair's left out the line's share of the order's discount. */
const sameDetails = ({ currency }: CustomerSale, sold: CustomerSaleItem, line: LineSnapshot) =>
  moneyOrZero(sold.discountAmount ?? 0, currency) === line.discountAmount && (sold.notes ?? "") === (line.notes ?? "");

/** Whether a draft from before drafts kept what they copied (1.0.4) still says what its sale says, as far as the document itself can tell. */
async function looksUnchanged(db: Db, { customerSnapshot, lineItems, sourceType, paymentMethod }: Invoice, sale: CustomerSale) {
  // A customer deleted since is still who bought it; a draft made after that names nobody.
  const buyer = await findByPublicId(db, customers, sale.customerId);
  const now = buildCustomerSnapshot(buyer?.deletedAt != null && customerSnapshot.walkIn ? null : buyer, customerSnapshot.name ?? "");
  const sold = await loadSaleLines(db, sale.publicId);
  const ofSale = sourceType === "customer_sale";
  return JSON.stringify(detailsUsed(now)) === JSON.stringify(detailsUsed(customerSnapshot)) &&
    (!ofSale || paymentMethod === sale.paymentMethod) &&
    sold.length === lineItems.length &&
    sold.every((line, index) => sameLine(sale, line, lineItems[index]) && (!ofSale || sameDetails(sale, line, lineItems[index]!)));
}

/**
 * Refuses to issue a draft invoice or receipt whose sale has a numbered one, was deleted, or no longer says what the
 * draft copied: of the sale, its customer, and the record it came from. What came back or was paid since is not on it.
 */
async function assertStillStands(db: Db, session: LocalSession, draft: Invoice) {
  if (!draft.sourceSaleId || !documentKindTraits(draft.documentKind).creditable) return;
  const [standing] = saleDocuments(db, draft.sourceSaleId);
  if (standing?.documentNumber != null) throw new HttpError(409, "The sale already has {{document}}. Remove this draft.", { document: standing.documentNumber });
  const sale = await findLive(db, customerSales, draft.sourceSaleId);
  if (!sale) throw new HttpError(409, "The sale this draft is for was deleted. Remove the draft, or bring the sale back in History.");
  if (draft.draftedFrom) {
    const { language, ...copied } = draft.draftedFrom;
    const now: Record<string, unknown> = takenFrom(await saleDocument(db, session, sale.publicId, language));
    if (Object.entries(copied).every(([field, value]) => JSON.stringify(value) === JSON.stringify(now[field]))) return;
  } else if (await looksUnchanged(db, draft, sale)) return;
  throw new HttpError(409, "The sale, its customer or its vehicle changed after this draft was made. Send the sale for invoicing again, and the new document replaces this draft.");
}

/** Issues a draft: numbers it in its kind's series and copies the issuer details onto it. An issued document comes back unchanged. */
const issueInvoice = defineHandler("invoices.issueInvoice", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const inv = await requireRecord(tx, invoices, args.id, "invoice", expectedVersion);
    if (inv.documentNumber != null) return issued(inv);
    if (inv.cancelledAt != null) throw new HttpError(409, "Cancelled documents cannot be issued");
    assertStillCredits(tx, inv.publicId);
    await assertStillStands(tx, session, inv);
    const fields = await issueFields(tx, inv.documentKind, inv.issueDate);
    return issued(await updateInvoice(tx, session, args, inv, expectedVersion, fields));
  }));

const updateDeliveryStatus = defineHandler("invoices.updateDeliveryStatus", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const inv = await requireRecord(tx, invoices, args.id, "invoice", expectedVersion);
    if (!documentKindTraits(inv.documentKind).tracksDelivery) throw new HttpError(409, "Only delivery notes carry a delivery status");
    if (inv.documentNumber == null) throw new HttpError(409, "Issue the delivery note before updating its delivery status");
    if (inv.cancelledAt != null) throw new HttpError(409, "Cancelled delivery notes cannot change delivery status");
    const current = inv.deliveryDetails ?? {};
    if (current.status === args.status) return issued(inv);
    assertStatusChange(DELIVERY_MACHINE, current.status ?? "issued", args.status, "delivery note");
    const updated = await updateInvoice(tx, session, args, inv, expectedVersion, {
      deliveryDetails: { ...current, status: args.status, deliveredAt: args.status === "delivered" ? Date.now() : null },
    });
    return issued(updated);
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
