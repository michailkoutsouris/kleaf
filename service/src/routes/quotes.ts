// Quotes/pro-formas on the business file (ADR-0002): non-fiscal sales offers
// with a draft → sent → accepted/declined lifecycle. The owner records the
// customer's answer: declining is a status change, accepting converts the
// quote into a customer sale (./customerSales.ts) in the same write
// transaction and links the two.
import { and, eq, isNull } from "drizzle-orm";

import { customerDisplayName } from "../../../src/shared/customer-name";
import { documentLanguage } from "../../../src/shared/document-wording";
import type { LineTax } from "../../../src/shared/tax-engine";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields, buildDeleteSyncFields } from "../lib/sync";
import { businessToday } from "../../../src/shared/business-dates";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import { customers, productsServices, quoteItems, quotes, roundTo, type Customer, type Quote, type QuoteItem } from "../local/schema";
import { HttpError } from "../session";
import { assertStatusChange } from "../lib/status-change";
import { isEnumValue } from "../../../src/shared/vocabulary";
import { QUOTE_MACHINE, QUOTE_STATUSES } from "../../../src/shared/vocabularies";
import { createSale } from "./customerSales";
import { allocateDocumentNumber, readDocumentSettings } from "./documentSeries";
import { resolveCustomerPrices } from "./priceLists";
import { readBusinessCurrency, readTaxSettings, taxLine } from "./settings";
import type { LocalRpcHandler as RpcHandler } from "./types";

const money = (v: unknown, f = 0) => {
  const n = Number(v);
  return roundTo(Number.isFinite(n) ? n : f, 2);
};
const qty = (v: unknown, f = 1) => {
  const n = Number(v);
  return Math.max(0, roundTo(Number.isFinite(n) ? n : f, 3));
};
const POLICY = { versionPolicy: "optional", externalEffects: "none" } as const;

// Resolve a client-supplied id to the string to match against a stored
// publicId. Prefer the normalized form, but fall back to the trimmed raw value
// so LEGACY publicIds (rows whose ids don't fit the strict [A-Z]{3}-[A-Z0-9]{8}
// pattern) still resolve instead of throwing. A genuinely empty id yields null.
const lookupId = (value: unknown): string | null => {
  const normalized = safeNormalizePublicId(value);
  if (normalized) return normalized;
  const raw = typeof value === "string" ? value.trim() : "";
  return raw || null;
};

const alloc = (db: Db, table: typeof quotes | typeof quoteItems, name: "quotes" | "quoteItems", orgId: string) =>
  allocatePublicId(name, async (candidate) =>
    (
      await db
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.organizationId, orgId), eq(table.publicId, candidate)))
        .limit(1)
    ).length > 0,
  );

async function getQuote(db: Db, orgId: string, id: string): Promise<Quote | null> {
  const norm = safeNormalizePublicId(id);
  if (!norm) return null;
  const rows = await db.select().from(quotes).where(and(eq(quotes.organizationId, orgId), eq(quotes.publicId, norm))).limit(1);
  return rows[0] ?? null;
}

async function itemsForQuote(db: Db, orgId: string, quotePublicId: string): Promise<QuoteItem[]> {
  return (await db.select().from(quoteItems).where(and(eq(quoteItems.organizationId, orgId), eq(quoteItems.quotePublicId, quotePublicId))))
    .filter((i) => i.deletedAt == null)
    .sort((a, b) => a.publicId.localeCompare(b.publicId));
}

const safeCurrent = (record: Quote) => ({
  publicId: record.publicId,
  version: record.version,
  status: record.status,
  acceptedSalePublicId: record.acceptedSalePublicId,
  deletedAt: record.deletedAt,
});

async function mapQuote(
  db: Db,
  orgId: string,
  quote: Quote,
  withItems = false,
  /** Pre-batched product names for the list view (avoids an N+1 per quote). */
  itemNames?: string[],
) {
  let customerName: string | undefined;
  let customerEmail: string | undefined;
  if (quote.customerPublicId) {
    const [c] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, quote.customerPublicId)))
      .limit(1);
    if (c && c.deletedAt == null) {
      customerName = customerDisplayName(c) || undefined;
      customerEmail = c.email ?? undefined;
    }
  }
  const items = withItems
    ? (await itemsForQuote(db, orgId, quote.publicId)).map((i) => ({
        id: i.publicId,
        catalogItemId: i.catalogItemPublicId ?? undefined,
        name: i.name,
        quantity: Number(i.quantity ?? 0),
        unitPrice: Number(i.unitPrice ?? 0),
        discountAmount: Number(i.discountAmount ?? 0),
        lineTotal: Number(i.lineTotal ?? 0),
        taxGroupId: i.taxGroupId ?? null,
        netAmount: Number(i.netAmount ?? i.lineTotal ?? 0),
        taxAmount: Number(i.taxAmount ?? 0),
        taxes: (i.taxes as LineTax[] | null) ?? [],
        notes: i.notes ?? undefined,
      }))
    : undefined;
  return {
    itemNames: itemNames ?? items?.map((i) => i.name) ?? [],
    id: quote.publicId,
    documentNumber: quote.documentNumber ?? undefined,
    customerPublicId: quote.customerPublicId ?? null,
    customerName,
    customerEmail,
    status: quote.status,
    issueDate: quote.issueDate ?? undefined,
    validUntil: quote.validUntil ?? undefined,
    currency: normalizeCurrencyCode(quote.currency),
    subtotal: Number(quote.subtotal ?? 0),
    vatAmount: Number(quote.vatAmount ?? 0),
    discountAmount: Number(quote.discountAmount ?? 0),
    total: Number(quote.total ?? 0),
    notes: quote.notes ?? undefined,
    acceptedSalePublicId: quote.acceptedSalePublicId ?? undefined,
    notice: quote.notice ?? null,
    language: documentLanguage(quote.language, "el"),
    version: quote.version,
    items,
  };
}

/**
 * Replace the quote's line items from a catalog-referenced list; returns totals.
 * Each line runs through the tax engine as a customer sale's would: its group
 * is the line's, else the customer's, else the catalog item's, else the
 * business default, and its price includes tax or not as the price oracle says.
 */
async function replaceItems(db: Db, orgId: string, quotePublicId: string, rawItems: any[], customer: Customer | null) {
  const now = Date.now();
  for (const it of await itemsForQuote(db, orgId, quotePublicId)) {
    await db
      .update(quoteItems)
      .set(buildDeleteSyncFields({ now, currentVersion: it.version }))
      .where(eq(quoteItems.id, it.id));
  }
  const lines = Array.isArray(rawItems) ? rawItems : [];
  const taxSettings = await readTaxSettings(db, orgId);
  const { prices } = await resolveCustomerPrices(db, orgId, customer?.publicId, lines);
  let subtotal = 0;
  let vatAmount = 0;
  let discountTotal = 0;
  let total = 0;
  for (const [index, raw] of lines.entries()) {
    const catId = lookupId(raw.catalogItemId);
    const [catRow] = catId
      ? await db
          .select()
          .from(productsServices)
          .where(and(eq(productsServices.organizationId, orgId), eq(productsServices.publicId, catId)))
          .limit(1)
      : [];
    const cat = catRow && catRow.deletedAt == null ? catRow : null;
    const quantity = qty(raw.quantity, 1);
    const unitPrice = money(raw.unitPrice, Number(cat?.defaultPrice ?? 0));
    const discountAmount = money(raw.discountAmount ?? 0, 0);
    const amount = Math.max(0, money(quantity * unitPrice - discountAmount));
    const { gross, ...taxed } = taxLine(taxSettings, amount, prices[index].pricesIncludeTax, raw.taxGroupId, customer?.taxGroupId, cat?.taxGroupId);
    subtotal += taxed.netAmount;
    vatAmount += taxed.taxAmount;
    total += gross;
    discountTotal += discountAmount;
    const publicId = await alloc(db, quoteItems, "quoteItems", orgId);
    await db.insert(quoteItems).values({
      organizationId: orgId,
      publicId,
      createdAt: now,
      ...buildCreateSyncFields({ now, syncId: publicId }),
      quotePublicId,
      catalogItemPublicId: cat?.publicId ?? null,
      name: toOptionalString(raw.name) ?? cat?.customName ?? "Item",
      quantity,
      unitPrice,
      discountAmount,
      lineTotal: gross,
      ...taxed,
      notes: toOptionalString(raw.notes),
    });
  }
  // A document's totals are the sums of its rounded lines.
  return {
    subtotal: money(subtotal, 0),
    vatAmount: money(vatAmount, 0),
    discountAmount: money(discountTotal, 0),
    total: money(total, 0),
  };
}

// ── handlers ────────────────────────────────────────────────────────────────

const listQuotes: RpcHandler = async ({ db, session }) => {
  const orgId = session.organizationId;
  const rows = await db.select().from(quotes).where(eq(quotes.organizationId, orgId));
  const active = rows
    .filter((r) => r.deletedAt == null)
    .sort((a, b) => (b.issueDate ?? "").localeCompare(a.issueDate ?? "") || Number(b.createdAt) - Number(a.createdAt));
  // Every quote's line names in one query, so the list's Products column needs no query per row.
  const allItems = await db.select().from(quoteItems).where(eq(quoteItems.organizationId, orgId));
  const namesByQuote = new Map<string, string[]>();
  for (const it of allItems.filter((i) => i.deletedAt == null).sort((a, b) => a.publicId.localeCompare(b.publicId))) {
    namesByQuote.set(it.quotePublicId, [...(namesByQuote.get(it.quotePublicId) ?? []), it.name]);
  }
  return Promise.all(active.map((q) => mapQuote(db, orgId, q, false, namesByQuote.get(q.publicId) ?? [])));
};

const getQuoteHandler: RpcHandler = async ({ db, session, args }) => {
  const q = await getQuote(db, session.organizationId, String(args.id));
  if (!q || q.deletedAt != null) return null;
  return mapQuote(db, session.organizationId, q, true);
};

const upsertQuote: RpcHandler = async ({ pool, session, args }) => {
  const orgId = session.organizationId;
  const customerId = lookupId(args.customerId);
  const requestedId = args.id ? lookupId(args.id) : null;
  return runOrgMutation(
    { pool, organizationId: orgId, operationName: "quotes.upsertQuote", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: null, policy: { isolation: "serializable", ...POLICY } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [...(requestedId ? [{ table: "quotes", publicId: requestedId }] : []), ...(customerId ? [{ table: "customers", publicId: customerId }] : [])]);
      let customer: Customer | null = null;
      if (customerId) {
        [customer = null] = await tx.select().from(customers).where(and(eq(customers.organizationId, orgId), eq(customers.publicId, customerId), isNull(customers.deletedAt))).limit(1);
        if (!customer) throw new HttpError(404, "Customer not found");
      }
      const customerPublicId = customer?.publicId ?? null;
      const existing = requestedId ? await getQuote(tx, orgId, requestedId) : null;
      if (existing?.deletedAt != null) throw new HttpError(404, "Quote not found");
      if (existing?.status === "accepted") throw new HttpError(409, "Accepted quotes cannot be edited");
      const now = Date.now();
      const publicId = existing?.publicId ?? requestedId ?? (await alloc(tx, quotes, "quotes", orgId));
      const header = {
        customerPublicId,
        status: existing ? existing.status : "draft",
        issueDate: toOptionalString(args.issueDate) ?? businessToday(session),
        validUntil: toOptionalString(args.validUntil),
        currency: normalizeCurrencyCode(args.currency) ?? existing?.currency ?? (await readBusinessCurrency(tx, orgId)),
        language: documentLanguage(args.language ?? existing?.language, "el"),
        notes: toOptionalString(args.notes),
      };
      let base: Quote;
      if (existing) {
        const rows = await tx
          .update(quotes)
          .set({ ...header, ...(args.syncId ? { syncId: args.syncId } : {}), updatedAt: now, version: atomicVersionIncrement(quotes.version) })
          .where(and(eq(quotes.id, existing.id), eq(quotes.version, expectedVersion ?? existing.version), isNull(quotes.deletedAt)))
          .returning();
        base = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => getQuote(tx, orgId, publicId), safeCurrent });
      } else {
        // Issued when first saved: numbered, with the validity notice it keeps from then on.
        const numbering = await allocateDocumentNumber(tx, orgId, "quote", header.issueDate);
        const { notice } = await readDocumentSettings(tx, orgId);
        await tx.insert(quotes).values({ organizationId: orgId, publicId, createdAt: now, subtotal: 0, vatAmount: 0, discountAmount: 0, total: 0, ...buildCreateSyncFields({ now, syncId: args.syncId ?? publicId }), ...header, ...numbering, notice });
        base = (await getQuote(tx, orgId, publicId))!;
      }
      const totals = await replaceItems(tx, orgId, publicId, args.items as unknown[], customer);
      const parentRows = await tx
        .update(quotes)
        .set({ ...totals, updatedAt: now, version: atomicVersionIncrement(quotes.version) })
        .where(and(eq(quotes.id, base.id), eq(quotes.version, base.version), isNull(quotes.deletedAt)))
        .returning();
      const saved = await resolveConditionalWrite({ updated: parentRows, expectedVersion: base.version, loadCurrent: () => getQuote(tx, orgId, publicId), safeCurrent });
      await logEntityActivity({ db: tx, session, args }, existing ? { action: "update", entityType: "quote", before: existing, after: saved } : { action: "create", entityType: "quote", before: null, after: saved });
      const result = await mapQuote(tx, orgId, saved, true);
      return { result, entityKinds: ["quotes", "quoteItems"], touchedSyncIds: [String(saved.syncId ?? publicId)] };
    },
  );
};

const updateQuoteStatus: RpcHandler = async ({ pool, session, args }) => {
  const orgId = session.organizationId;
  const status = args.status;
  if (!isEnumValue(QUOTE_STATUSES, status)) throw new HttpError(400, "Invalid status");
  return runOrgMutation(
    { pool, organizationId: orgId, operationName: "quotes.updateQuoteStatus", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: null, policy: { isolation: "read-committed", ...POLICY } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "quotes", publicId: String(args.id) }]);
      const quote = await getQuote(tx, orgId, String(args.id));
      if (!quote || quote.deletedAt != null) throw new HttpError(404, "Quote not found");
      assertStatusChange(QUOTE_MACHINE, quote.status, status, "quote");
      const rows = await tx
        .update(quotes)
        .set({ status, updatedAt: Date.now(), version: atomicVersionIncrement(quotes.version) })
        .where(and(eq(quotes.id, quote.id), eq(quotes.version, expectedVersion ?? quote.version), isNull(quotes.deletedAt)))
        .returning();
      const saved = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? quote.version, loadCurrent: () => getQuote(tx, orgId, quote.publicId), safeCurrent });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "quote", before: quote, after: saved });
      const result = await mapQuote(tx, orgId, saved);
      return { result, entityKinds: ["quotes"], touchedSyncIds: [String(saved.syncId ?? saved.publicId)] };
    },
  );
};

const deleteQuote: RpcHandler = async ({ pool, session, args }) => {
  const orgId = session.organizationId;
  return runOrgMutation(
    { pool, organizationId: orgId, operationName: "quotes.deleteQuote", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: null, policy: { isolation: "read-committed", ...POLICY } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "quotes", publicId: String(args.id) }]);
      const quote = await getQuote(tx, orgId, String(args.id));
      const result = { success: true };
      if (!quote || quote.deletedAt != null) return { result, entityKinds: ["quotes"], touchedSyncIds: [String(quote?.syncId ?? args.id)] };
      if (quote.status === "accepted") throw new HttpError(409, "Accepted quotes cannot be deleted");
      const now = Date.now();
      const rows = await tx
        .update(quotes)
        .set({ deletedAt: now, updatedAt: now, version: atomicVersionIncrement(quotes.version) })
        .where(and(eq(quotes.id, quote.id), eq(quotes.version, expectedVersion ?? quote.version), isNull(quotes.deletedAt)))
        .returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? quote.version, loadCurrent: () => getQuote(tx, orgId, quote.publicId), safeCurrent });
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "quote", before: quote, after: null });
      return { result, entityKinds: ["quotes"], touchedSyncIds: [String(quote.syncId ?? quote.publicId)] };
    },
  );
};

const SALE_ENTITY_KINDS = ["customerSales", "customerSaleItems", "customerSaleItemStockImpacts", "customers", "inventoryItems", "inventoryStockMovements"];

/**
 * Accept a quote: create a customer sale from its lines and stamp the quote
 * accepted, linked to the sale. Idempotent: an already-accepted quote returns
 * its sale, whatever the client mutation id.
 */
const convertToSale: RpcHandler = async ({ pool, session, args }) => {
  const orgId = session.organizationId;
  return runOrgMutation(
    { pool, organizationId: orgId, operationName: "quotes.convertToSale", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: null, policy: { isolation: "serializable", ...POLICY } },
    async ({ tx, expectedVersion }) => {
      const requestedId = lookupId(args.id);
      if (!requestedId) throw new HttpError(404, "Quote not found");
      await lockMutationResources(tx, [{ table: "quotes", publicId: requestedId }]);
      const quote = await getQuote(tx, orgId, requestedId);
      if (!quote || quote.deletedAt != null) throw new HttpError(404, "Quote not found");
      if (expectedVersion != null && expectedVersion !== quote.version) {
        await resolveConditionalWrite({ updated: [], expectedVersion, loadCurrent: () => getQuote(tx, orgId, quote.publicId), safeCurrent });
      }
      if (quote.status === "accepted" && quote.acceptedSalePublicId) {
        return {
          result: { quoteId: quote.publicId, saleId: quote.acceptedSalePublicId, status: "accepted" },
          entityKinds: ["quotes", "customerSales"],
          touchedSyncIds: [String(quote.syncId ?? quote.publicId)],
        };
      }

      const lineItems = (await itemsForQuote(tx, orgId, quote.publicId)).filter((item) => item.catalogItemPublicId);
      if (lineItems.length === 0) throw new HttpError(409, "The quote has no catalog-linked items to sell");

      // The canonical sale save, inside this transaction, so stock, the
      // customer's totals, the sale and the quote's link commit or roll back together.
      const quoteSuffix = quote.publicId.includes("-") ? quote.publicId.slice(quote.publicId.indexOf("-") + 1) : quote.publicId;
      const salePublicId = `SAL-${quoteSuffix}`;
      const sale = await createSale(tx, session, {
        id: salePublicId,
        syncId: salePublicId,
        clientMutationId: args.clientMutationId,
        customerId: quote.customerPublicId ?? undefined,
        date: toOptionalString(args.saleDate) ?? businessToday(session),
        paymentMethod: toOptionalString(args.paymentMethod) ?? "transfer",
        paymentStatus: "unpaid",
        items: lineItems.map((item) => ({
          catalogItemId: item.catalogItemPublicId,
          quantity: Number(item.quantity ?? 1),
          unitPrice: Number(item.unitPrice ?? 0),
          discountAmount: Number(item.discountAmount ?? 0),
          taxGroupId: item.taxGroupId ?? undefined,
          notes: item.notes ?? undefined,
        })),
        notes: `From quote ${quote.publicId}`,
      });

      const rows = await tx
        .update(quotes)
        .set({ status: "accepted", acceptedSalePublicId: salePublicId, updatedAt: Date.now(), version: atomicVersionIncrement(quotes.version) })
        .where(and(eq(quotes.id, quote.id), eq(quotes.version, expectedVersion ?? quote.version), isNull(quotes.deletedAt)))
        .returning();
      const saved = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? quote.version, loadCurrent: () => getQuote(tx, orgId, quote.publicId), safeCurrent });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "quote", before: quote, after: saved });
      return {
        result: { quoteId: quote.publicId, saleId: salePublicId, status: "accepted" },
        entityKinds: ["quotes", ...SALE_ENTITY_KINDS],
        touchedSyncIds: [String(saved.syncId ?? quote.publicId), ...sale.touchedSyncIds],
      };
    },
  );
};

export const quoteHandlers: Record<string, RpcHandler> = {
  "quotes.listQuotes": listQuotes,
  "quotes.getQuote": getQuoteHandler,
  "quotes.upsertQuote": upsertQuote,
  "quotes.updateQuoteStatus": updateQuoteStatus,
  "quotes.deleteQuote": deleteQuote,
  "quotes.convertToSale": convertToSale,
};

export const quoteMutations = [
  "quotes.upsertQuote",
  "quotes.updateQuoteStatus",
  "quotes.deleteQuote",
  "quotes.convertToSale",
];
