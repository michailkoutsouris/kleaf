// Quotes / προσφορές domain (Tier 1). Non-fiscal sales offers with a
// draft → sent → accepted/declined lifecycle. Accepting a quote converts it
// into a customer sale (via the customerSales handler) and links the two.
import { and, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import {
  customers,
  productsServices,
  quoteItems,
  quotes,
} from "../db/schema";
import { logEntityActivity } from "../lib/activity";
import { allocatePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { businessCurrency } from "../lib/businessCurrency";
import { normalizeCurrencyCode, toOptionalString } from "../lib/normalize";
import {
  buildCreateSyncFields,
  buildDeleteSyncFields,
} from "../lib/sync";
import { runOrgMutation } from "../lib/mutation-executor";
import { atomicVersionIncrement, lockMutationResources, resolveConditionalWrite } from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";
import {
  CUSTOMER_SALE_ENTITY_KINDS,
  upsertCustomerSaleInTransaction,
} from "./customerSalesPostgres";
import { businessToday } from "../lib/zonedDateTime";

type Quote = typeof quotes.$inferSelect;
type QuoteItem = typeof quoteItems.$inferSelect;

const money = (v: unknown, f = 0) => {
  const n = Number(v);
  return Math.round((Number.isFinite(n) ? n : f) * 100) / 100;
};
const qty = (v: unknown, f = 1) => {
  const n = Number(v);
  return Math.max(0, Math.round((Number.isFinite(n) ? n : f) * 1000) / 1000);
};
const STATUSES = new Set(["draft", "sent", "accepted", "declined"]);

// Resolve a client-supplied id to the string to match against a stored
// publicId. Prefer the normalized form, but fall back to the trimmed raw value
// so LEGACY publicIds (pre-migration rows whose ids don't fit the strict
// [A-Z]{3}-[A-Z0-9]{8} pattern) still resolve instead of throwing a 500.
// Never throws — a genuinely empty id yields null (caller treats as "none").
const lookupId = (value: unknown): string | null => {
  const normalized = safeNormalizePublicId(value);
  if (normalized) return normalized;
  const raw = typeof value === "string" ? value.trim() : "";
  return raw || null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const exists = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const alloc = (db: Db, table: any, name: any, orgId: string) =>
  allocatePublicId(name, (c) => exists(db, table, orgId, c));

async function getQuote(db: Db, orgId: string, id: string): Promise<Quote | null> {
  const norm = safeNormalizePublicId(id);
  if (!norm) return null;
  const rows = await db.select().from(quotes)
    .where(and(eq(quotes.organizationId, orgId), eq(quotes.publicId, norm))).limit(1);
  return rows[0] ?? null;
}

async function itemsForQuote(db: Db, orgId: string, quotePublicId: string): Promise<QuoteItem[]> {
  return (await db.select().from(quoteItems)
    .where(and(eq(quoteItems.organizationId, orgId), eq(quoteItems.quotePublicId, quotePublicId))))
    .filter((i) => i.deletedAt == null)
    .sort((a, b) => a.publicId.localeCompare(b.publicId));
}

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
    const c = (await db.select().from(customers)
      .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, quote.customerPublicId))).limit(1))[0];
    if (c && c.deletedAt == null) {
      customerName = c.companyName || c.fullName || undefined;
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
        vatRate: Number(i.vatRate ?? 0),
        lineTotal: Number(i.lineTotal ?? 0),
        notes: i.notes ?? undefined,
      }))
    : undefined;
  return {
    itemNames: itemNames ?? items?.map((i) => i.name) ?? [],
    id: quote.publicId,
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
    items,
  };
}

/** Replace the quote's line items from a catalog-referenced list; returns totals. */
async function replaceItems(
  db: Db,
  orgId: string,
  userId: string,
  quotePublicId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rawItems: any[],
) {
  const now = Date.now();
  const existing = await db.select().from(quoteItems)
    .where(and(eq(quoteItems.organizationId, orgId), eq(quoteItems.quotePublicId, quotePublicId)));
  for (const it of existing) {
    if (it.deletedAt != null) continue;
    await db.update(quoteItems)
      .set(buildDeleteSyncFields({ now, currentVersion: it.version, userId }))
      .where(and(eq(quoteItems.organizationId, orgId), eq(quoteItems.quotePublicId, quotePublicId), eq(quoteItems.id, it.id)));
  }
  let subtotal = 0;
  let vatAmount = 0;
  let discountTotal = 0;
  for (const raw of Array.isArray(rawItems) ? rawItems : []) {
    const catId = lookupId(raw.catalogItemId);
    const catRows = catId
      ? await db.select().from(productsServices)
          .where(and(eq(productsServices.organizationId, orgId), eq(productsServices.publicId, catId))).limit(1)
      : [];
    const cat = catRows[0] && catRows[0].deletedAt == null ? catRows[0] : null;
    const quantity = qty(raw.quantity, 1);
    const unitPrice = money(raw.unitPrice, Number(cat?.defaultPrice ?? 0));
    const discountAmount = money(raw.discountAmount ?? 0, 0);
    const vatRate = money(raw.vatRate ?? cat?.vatRate ?? 0, 0);
    const lineNet = Math.max(0, quantity * unitPrice - discountAmount);
    const lineVat = money((lineNet * vatRate) / 100, 0);
    subtotal += lineNet;
    vatAmount += lineVat;
    discountTotal += discountAmount;
    const publicId = await alloc(db, quoteItems, "quoteItems", orgId);
    await db.insert(quoteItems).values({
      organizationId: orgId,
      publicId,
      createdAt: now,
      ...buildCreateSyncFields({ now, userId, syncId: publicId }),
      quotePublicId,
      catalogItemPublicId: cat?.publicId ?? null,
      name: toOptionalString(raw.name) ?? cat?.customName ?? "Item",
      quantity,
      unitPrice,
      discountAmount,
      vatRate,
      lineTotal: money(lineNet + lineVat, 0),
      notes: toOptionalString(raw.notes),
    });
  }
  return {
    subtotal: money(subtotal, 0),
    vatAmount: money(vatAmount, 0),
    discountAmount: money(discountTotal, 0),
    total: money(subtotal + vatAmount, 0),
  };
}

// ── handlers ────────────────────────────────────────────────────────────────

const listQuotes: RpcHandler = async ({ db, session }) => {
  const orgId = session.organizationId;
  const rows = await db.select().from(quotes).where(eq(quotes.organizationId, orgId));
  const active = rows.filter((r) => r.deletedAt == null)
    .sort((a, b) => (b.issueDate ?? "").localeCompare(a.issueDate ?? "") || Number(b.createdAt) - Number(a.createdAt));
  // Batch every quote's line-item names in one query, grouped by quote, so the
  // list can show a Products column without an N+1 per row.
  const allItems = await db.select().from(quoteItems).where(eq(quoteItems.organizationId, orgId));
  const namesByQuote = new Map<string, string[]>();
  for (const it of allItems.filter((i) => i.deletedAt == null)
    .sort((a, b) => a.publicId.localeCompare(b.publicId))) {
    const list = namesByQuote.get(it.quotePublicId) ?? [];
    list.push(it.name);
    namesByQuote.set(it.quotePublicId, list);
  }
  return Promise.all(
    active.map((q) => mapQuote(db, orgId, q, false, namesByQuote.get(q.publicId) ?? [])),
  );
};

const getQuoteHandler: RpcHandler = async ({ db, session, args }) => {
  const q = await getQuote(db, session.organizationId, String(args.id));
  if (!q || q.deletedAt != null) return null;
  return mapQuote(db, session.organizationId, q, true);
};

const upsertQuote: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const customerId = lookupId(args.customerId);
  const requestedId = args.id ? lookupId(args.id) : null;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "quotes.upsertQuote", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [...(requestedId ? [{ table: "quotes", publicId: requestedId }] : []), ...(customerId ? [{ table: "customers", publicId: customerId }] : [])]);
      let customerPublicId: string | null = null;
      if (customerId) {
        const customer = (await tx.select().from(customers).where(and(eq(customers.organizationId, orgId), eq(customers.publicId, customerId), isNull(customers.deletedAt))).limit(1))[0];
        if (!customer) throw new HttpError(404, "Customer not found");
        customerPublicId = customer.publicId;
      }
      const existing = requestedId ? await getQuote(tx, orgId, requestedId) : null;
      if (existing?.deletedAt != null) throw new HttpError(404, "Quote not found");
      if (existing?.status === "accepted") throw new HttpError(409, "Accepted quotes cannot be edited");
      const now = Date.now();
      const publicId = existing?.publicId ?? requestedId ?? await alloc(tx, quotes, "quotes", orgId);
      const header = { customerPublicId, status: existing ? existing.status : "draft", issueDate: toOptionalString(args.issueDate) ?? businessToday(session), validUntil: toOptionalString(args.validUntil), currency: normalizeCurrencyCode(args.currency) ?? existing?.currency ?? (await businessCurrency(tx, orgId)), notes: toOptionalString(args.notes) };
      let base: Quote;
      if (existing) {
        const rows = await tx.update(quotes).set({ ...header, ...(args.syncId ? { syncId: args.syncId } : {}), updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(quotes.version) }).where(and(eq(quotes.organizationId, orgId), eq(quotes.publicId, publicId), eq(quotes.version, expectedVersion ?? existing.version), isNull(quotes.deletedAt))).returning();
        base = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => getQuote(tx, orgId, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }) });
      } else {
        await tx.insert(quotes).values({ organizationId: orgId, publicId, createdByUserId: userId, createdAt: now, subtotal: 0, vatAmount: 0, discountAmount: 0, total: 0, ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...header });
        base = (await getQuote(tx, orgId, publicId))!;
      }
      const totals = await replaceItems(tx, orgId, userId, publicId, args.items as unknown[]);
      const parentRows = await tx.update(quotes).set({ ...totals, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(quotes.version) }).where(and(eq(quotes.organizationId, orgId), eq(quotes.publicId, publicId), eq(quotes.version, base.version), isNull(quotes.deletedAt))).returning();
      const saved = await resolveConditionalWrite({ updated: parentRows, expectedVersion: base.version, loadCurrent: () => getQuote(tx, orgId, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }) });
      await logEntityActivity({ db: tx, session, args }, existing ? { action: "update", entityType: "quote", before: existing, after: saved } : { action: "create", entityType: "quote", before: null, after: saved });
      const result = await mapQuote(tx, orgId, saved, true);
      return { result, entityKinds: ["quotes", "quoteItems"], touchedSyncIds: [String(saved.syncId ?? publicId)] };
    },
  );
};

const updateQuoteStatus: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const status = String(args.status ?? "");
  if (!STATUSES.has(status)) throw new HttpError(400, "Invalid status");
  if (status === "accepted") throw new HttpError(409, "Use convertToSale to accept a quote");
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "quotes.updateQuoteStatus", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "quotes", publicId: String(args.id) }]);
      const quote = await getQuote(tx, orgId, String(args.id));
      if (!quote || quote.deletedAt != null) throw new HttpError(404, "Quote not found");
      if (quote.status === "accepted") throw new HttpError(409, "Accepted quotes cannot change status");
      const rows = await tx.update(quotes).set({ status, updatedAt: Date.now(), updatedByUserId: userId, version: atomicVersionIncrement(quotes.version) }).where(and(eq(quotes.organizationId, orgId), eq(quotes.publicId, quote.publicId), eq(quotes.version, expectedVersion ?? quote.version), isNull(quotes.deletedAt))).returning();
      const saved = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? quote.version, loadCurrent: () => getQuote(tx, orgId, quote.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }) });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "quote", before: quote, after: saved });
      const result = await mapQuote(tx, orgId, saved);
      return { result, entityKinds: ["quotes"], touchedSyncIds: [String(saved.syncId ?? saved.publicId)] };
    },
  );
};

const deleteQuote: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "quotes.deleteQuote", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "quotes", publicId: String(args.id) }]);
      const quote = await getQuote(tx, orgId, String(args.id));
      const result = { success: true };
      if (!quote || quote.deletedAt != null) return { result, entityKinds: ["quotes"], touchedSyncIds: [String(quote?.syncId ?? args.id)] };
      if (quote.status === "accepted") throw new HttpError(409, "Accepted quotes cannot be deleted");
      const now = Date.now();
      const rows = await tx.update(quotes).set({ deletedAt: now, deletedByUserId: userId, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(quotes.version) }).where(and(eq(quotes.organizationId, orgId), eq(quotes.publicId, quote.publicId), eq(quotes.version, expectedVersion ?? quote.version), isNull(quotes.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? quote.version, loadCurrent: () => getQuote(tx, orgId, quote.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, status: record.status, deletedAt: record.deletedAt }) });
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "quote", before: quote, after: null });
      return { result, entityKinds: ["quotes"], touchedSyncIds: [String(quote.syncId ?? quote.publicId)] };
    },
  );
};

/**
 * Accept a quote → create a customer sale from its lines and stamp the quote
 * accepted (linked to the sale). Idempotent: an already-accepted quote returns
 * its existing sale link.
 */
const convertToSale: RpcHandler = async (ctx) => {
  const { env, pool, session, args } = ctx;
  const { organizationId: orgId, userId } = session;
  const txPool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: txPool,
        organizationId: orgId,
        operationName: "quotes.convertToSale",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        const requestedId = lookupId(args.id);
        if (!requestedId) throw new HttpError(404, "Quote not found");
        await lockMutationResources(tx, [
          { table: "quotes", publicId: requestedId },
        ]);
        const quote = await getQuote(tx, orgId, requestedId);
        if (!quote || quote.deletedAt != null) {
          throw new HttpError(404, "Quote not found");
        }
        if (expectedVersion != null && expectedVersion !== quote.version) {
          await resolveConditionalWrite({
            updated: [],
            expectedVersion,
            loadCurrent: () => getQuote(tx, orgId, quote.publicId),
            safeCurrent: (record) => ({
              publicId: record.publicId,
              version: record.version,
              status: record.status,
              acceptedSalePublicId: record.acceptedSalePublicId,
              deletedAt: record.deletedAt,
            }),
          });
        }
        if (quote.status === "accepted" && quote.acceptedSalePublicId) {
          const result = {
            quoteId: quote.publicId,
            saleId: quote.acceptedSalePublicId,
            status: "accepted",
          };
          return {
            result,
            entityKinds: ["quotes", "customerSales"],
            touchedSyncIds: [String(quote.syncId ?? quote.publicId)],
          };
        }

        const items = await itemsForQuote(tx, orgId, quote.publicId);
        const lineItems = items.filter((item) => item.catalogItemPublicId);
        if (lineItems.length === 0) {
          throw new HttpError(409, "The quote has no catalog-linked items to sell");
        }

        // Reuse the canonical sale implementation inside this transaction so
        // stock, customer aggregates, sale rows, and the quote link either all
        // commit or all roll back together.
        const quoteSuffix = quote.publicId.includes("-")
          ? quote.publicId.slice(quote.publicId.indexOf("-") + 1)
          : quote.publicId;
        const salePublicId = `SAL-${quoteSuffix}`;
        const saleOutcome = await upsertCustomerSaleInTransaction({
          tx,
          session,
          args: {
            id: salePublicId,
            syncId: salePublicId,
            customerId: quote.customerPublicId ?? undefined,
            date: toOptionalString(args.saleDate) ?? businessToday(ctx.session),
            paymentMethod: toOptionalString(args.paymentMethod) ?? "transfer",
            paymentStatus: "unpaid",
            items: lineItems.map((item) => ({
              catalogItemId: item.catalogItemPublicId,
              quantity: Number(item.quantity ?? 1),
              unitPrice: Number(item.unitPrice ?? 0),
              discountAmount: Number(item.discountAmount ?? 0),
              notes: item.notes ?? undefined,
            })),
            notes: `From quote ${quote.publicId}`,
          },
        });

        const rows = await tx.update(quotes).set({
          status: "accepted",
          acceptedSalePublicId: salePublicId,
          updatedAt: Date.now(),
          updatedByUserId: userId,
          version: atomicVersionIncrement(quotes.version),
        }).where(and(
          eq(quotes.organizationId, orgId),
          eq(quotes.publicId, quote.publicId),
          eq(quotes.version, expectedVersion ?? quote.version),
          isNull(quotes.deletedAt),
        )).returning();
        const saved = await resolveConditionalWrite({
          updated: rows,
          expectedVersion: expectedVersion ?? quote.version,
          loadCurrent: () => getQuote(tx, orgId, quote.publicId),
          safeCurrent: (record) => ({
            publicId: record.publicId,
            version: record.version,
            status: record.status,
            acceptedSalePublicId: record.acceptedSalePublicId,
            deletedAt: record.deletedAt,
          }),
        });
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "update",
            entityType: "quote",
            before: quote,
            after: saved,
          },
        );
        const result = {
          quoteId: quote.publicId,
          saleId: salePublicId,
          status: "accepted",
        };
        return {
          result,
          entityKinds: ["quotes", ...CUSTOMER_SALE_ENTITY_KINDS],
          touchedSyncIds: [
            String(saved.syncId ?? quote.publicId),
            ...saleOutcome.touchedSyncIds,
          ],
        };
      },
    );
  } finally {
    if (!pool) await txPool.end().catch(() => undefined);
  }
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
