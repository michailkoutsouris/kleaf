// Quotes/pro-formas on the business file (ADR-0002): non-fiscal sales offers
// with a draft → sent → accepted/declined lifecycle. The owner records the
// customer's answer: declining is a status change, accepting converts the
// quote into a customer sale (./customerSales.ts) in the same write
// transaction and links the two.
import { roundMoney, roundQuantity } from "../../../src/shared/rounding";
import { and, eq } from "drizzle-orm";

import { buildIssuerSnapshot, missingIssuerDetails } from "../../../src/shared/business-documents";
import { customerDisplayName } from "../../../src/shared/customer-name";
import { documentLanguage } from "../../../src/shared/document-wording";
import type { LineTax } from "../../../src/shared/tax-engine";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, PUBLIC_ID_PREFIXES, rePrefixPublicId, safeNormalizePublicId } from "../lib/publicIds";

import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import { customers, productsServices, quoteItems, quotes, type Customer, type Quote, type QuoteItem, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { assertStatusChange } from "../lib/status-change";
import { hasStatus } from "../../../src/shared/vocabulary";
import { QUOTE_MACHINE, LOCKED_QUOTE_STATUSES } from "../../../src/shared/vocabularies";
import { createSale } from "./customerSales";
import { findProfile } from "./businessProfile";
import { allocateDocumentNumber, readDocumentSettings } from "./documentSeries";
import { resolveCustomerPrices } from "./priceLists";
import { readSettings, taxLine } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { assertVersion, findByPublicId, findForUpsert, findLive, requireRecord, softDelete, updateVersioned } from "../local/entity-store";

const money = (v: unknown, f = 0) => {
  const n = Number(v);
  return roundMoney(Number.isFinite(n) ? n : f);
};
const qty = (v: unknown, f = 1) => {
  const n = Number(v);
  return Math.max(0, roundQuantity(Number.isFinite(n) ? n : f));
};

/**
 * The issuer a quote prints once it leaves draft: frozen then, as an issued
 * invoice's is (the same snapshot), and kept through later moves; back in
 * draft it prints the live profile again. An incomplete profile is not
 * frozen (null prints the live one), so details filled in later still reach
 * the quote; the next move freezes them.
 */
async function issuerFor(db: Db, quote: Quote, status: string) {
  if (status === "draft") return null;
  if (quote.issuerSnapshot) return quote.issuerSnapshot;
  const profile = (await findProfile(db)) ?? {};
  const { hasTaxId, country } = await readDocumentSettings(db);
  return missingIssuerDetails(profile, hasTaxId).length > 0 ? null : buildIssuerSnapshot(profile, country);
}

async function itemsForQuote(db: Db, quotePublicId: string): Promise<QuoteItem[]> {
  return (await db.select().from(quoteItems).where(and(eq(quoteItems.quotePublicId, quotePublicId))))
    .filter((i) => i.deletedAt == null)
    .sort((a, b) => a.publicId.localeCompare(b.publicId));
}


async function mapQuote(
  db: Db,
  quote: Quote,
  withItems = false,
  /** Pre-batched product names for the list view (avoids an N+1 per quote). */
  itemNames?: string[],
) {
  let customerName: string | undefined;
  let customerEmail: string | undefined;
  if (quote.customerPublicId) {
    const c = await findLive(db, customers, quote.customerPublicId);
    if (c) {
      customerName = customerDisplayName(c) || undefined;
      customerEmail = c.email ?? undefined;
    }
  }
  const items = withItems
    ? (await itemsForQuote(db, quote.publicId)).map((i) => ({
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
    language: documentLanguage(quote.language), // always stored: upsert sets it
    issuerSnapshot: quote.issuerSnapshot ?? null,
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
async function replaceItems(db: Db, quotePublicId: string, rawItems: any[], customer: Customer | null) {
  const now = Date.now();
  for (const it of await itemsForQuote(db, quotePublicId)) {
    await db
      .update(quoteItems)
      .set({ deletedAt: now, version: NEXT_VERSION, updatedAt: now })
      .where(eq(quoteItems.id, it.id));
  }
  const lines = Array.isArray(rawItems) ? rawItems : [];
  const taxSettings = (await readSettings(db)).tax;
  const { prices } = await resolveCustomerPrices(db, customer?.publicId, lines);
  let subtotal = 0;
  let vatAmount = 0;
  let discountTotal = 0;
  let total = 0;
  for (const [index, raw] of lines.entries()) {
    const cat = await findLive(db, productsServices, raw.catalogItemId);
    // As a sale's line: a quote sells catalog items, so one that is gone is refused.
    if (!cat) throw new HttpError(404, `Catalog item ${raw.catalogItemId} is not available`);
    const quantity = qty(raw.quantity, 1);
    const unitPrice = money(raw.unitPrice, Number(cat.defaultPrice ?? 0));
    const discountAmount = money(raw.discountAmount ?? 0, 0);
    const amount = Math.max(0, money(quantity * unitPrice - discountAmount));
    const { gross, ...taxed } = taxLine(taxSettings, amount, prices[index].pricesIncludeTax, raw.taxGroupId, customer?.taxGroupId, cat.taxGroupId);
    subtotal += taxed.netAmount;
    vatAmount += taxed.taxAmount;
    total += gross;
    discountTotal += discountAmount;
    const publicId = allocatePublicId(db, "quoteItems");
    await db.insert(quoteItems).values({
      publicId,
      ...createStamp(now),
      quotePublicId,
      catalogItemPublicId: cat.publicId,
      name: toOptionalString(raw.name) ?? cat.customName,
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

const listQuotes = defineHandler("quotes.listQuotes", async ({ db }) => {
  const rows = await db.select().from(quotes);
  const active = rows
    .filter((r) => r.deletedAt == null)
    .sort((a, b) => (b.issueDate ?? "").localeCompare(a.issueDate ?? "") || Number(b.createdAt) - Number(a.createdAt));
  // Every quote's line names in one query, so the list's Products column needs no query per row.
  const allItems = await db.select().from(quoteItems);
  const namesByQuote = new Map<string, string[]>();
  for (const it of allItems.filter((i) => i.deletedAt == null).sort((a, b) => a.publicId.localeCompare(b.publicId))) {
    namesByQuote.set(it.quotePublicId, [...(namesByQuote.get(it.quotePublicId) ?? []), it.name]);
  }
  return Promise.all(active.map((q) => mapQuote(db, q, false, namesByQuote.get(q.publicId) ?? [])));
});

const getQuoteHandler = defineHandler("quotes.getQuote", async ({ db, args }) => {
  const q = await findLive(db, quotes, args.id);
  if (!q) return null;
  return mapQuote(db, q, true);
});

const upsertQuote = defineHandler("quotes.upsertQuote", async ({ pool, session, args }) => {
  const customerId = safeNormalizePublicId(args.customerId);
  const requestedId = args.id ? safeNormalizePublicId(args.id) : null;
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      let customer: Customer | null = null;
      if (customerId) {
        customer = await findLive(tx, customers, customerId);
        if (!customer) throw new HttpError(404, "Customer not found");
      }
      const customerPublicId = customer?.publicId ?? null;
      const existing = requestedId ? await findForUpsert(tx, quotes, requestedId, expectedVersion) : null;
      if (hasStatus(LOCKED_QUOTE_STATUSES, existing?.status)) throw new HttpError(409, "Accepted quotes cannot be edited");
      const now = Date.now();
      const publicId = existing?.publicId ?? requestedId ?? allocatePublicId(tx, "quotes");
      const header = {
        customerPublicId,
        status: existing ? existing.status : "draft",
        issueDate: toOptionalString(args.issueDate) ?? session.today,
        validUntil: toOptionalString(args.validUntil),
        currency: normalizeCurrencyCode(args.currency) ?? existing?.currency ?? ((await readSettings(tx)).currency),
        language: documentLanguage(args.language ?? existing?.language, (await readSettings(tx)).documentLanguage),
        notes: toOptionalString(args.notes),
      };
      let base: Quote;
      if (existing) {
        base = await updateVersioned(tx, quotes, existing, expectedVersion, header);
      } else {
        // Issued when first saved: numbered, with the validity notice it keeps from then on.
        const numbering = await allocateDocumentNumber(tx, "quote", header.issueDate);
        const { notice } = await readDocumentSettings(tx);
        await tx.insert(quotes).values({ publicId, subtotal: 0, vatAmount: 0, discountAmount: 0, total: 0, ...createStamp(now), ...header, ...numbering, notice });
        base = (await findByPublicId(tx, quotes, publicId))!;
      }
      const totals = await replaceItems(tx, publicId, args.items as unknown[], customer);
      const saved = await updateVersioned(tx, quotes, base, undefined, totals);
      await logEntityActivity({ db: tx, session, args }, existing ? { action: "update", entityType: "quote", before: existing, after: saved } : { action: "create", entityType: "quote", before: null, after: saved });
      const result = await mapQuote(tx, saved, true);
      return { result};
    },
  );
});

const updateQuoteStatus = defineHandler("quotes.updateQuoteStatus", async ({ pool, session, args }) => {
  const status = args.status;
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const quote = await requireRecord(tx, quotes, args.id, "Quote", expectedVersion);
      assertStatusChange(QUOTE_MACHINE, quote.status, status, "quote");
      const saved = await updateVersioned(tx, quotes, quote, expectedVersion, { status, issuerSnapshot: await issuerFor(tx, quote, status) });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "quote", before: quote, after: saved });
      const result = await mapQuote(tx, saved);
      return { result};
    },
  );
});

const deleteQuote = defineHandler("quotes.deleteQuote", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const quote = await findLive(tx, quotes, args.id);
    if (hasStatus(LOCKED_QUOTE_STATUSES, quote?.status)) throw new HttpError(409, "Accepted quotes cannot be deleted");
    await softDelete({ db: tx, session, args }, quotes, { id: args.id, expectedVersion, what: "Quote", entityType: "quote" });
    return { result: { success: true } };
  }));

/**
 * Accept a quote: create a customer sale from its lines and stamp the quote
 * accepted, linked to the sale. Idempotent: an already-accepted quote returns
 * its sale, whatever the client mutation id.
 */
const convertToSale = defineHandler("quotes.convertToSale", async ({ pool, session, args }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const quote = await requireRecord(tx, quotes, args.id, "Quote", expectedVersion);
      assertVersion(quote, expectedVersion);
      if (quote.status === "accepted" && quote.acceptedSalePublicId) {
        return {
          result: { quoteId: quote.publicId, saleId: quote.acceptedSalePublicId, status: "accepted" },
        };
      }

      const lineItems = (await itemsForQuote(tx, quote.publicId)).filter((item) => item.catalogItemPublicId);
      if (lineItems.length === 0) throw new HttpError(409, "The quote has no catalog-linked items to sell");

      // The canonical sale save, inside this transaction, so stock, the
      // customer's totals, the sale and the quote's link commit or roll back together.
      const salePublicId = rePrefixPublicId(quote.publicId, PUBLIC_ID_PREFIXES.customerSales);
      await createSale(tx, session, {
        id: salePublicId,
        clientMutationId: args.clientMutationId,
        customerId: quote.customerPublicId ?? undefined,
        date: toOptionalString(args.saleDate) ?? session.today,
        paymentMethod: args.paymentMethod ?? "transfer",
        paymentStatus: "unpaid",
        items: lineItems.map((item) => ({
          catalogItemId: item.catalogItemPublicId,
          quantity: Number(item.quantity ?? 1),
          unitPrice: Number(item.unitPrice ?? 0),
          discountAmount: Number(item.discountAmount ?? 0),
          taxGroupId: item.taxGroupId ?? undefined,
          notes: item.notes ?? undefined,
        })),
      }, { type: "quote", id: quote.publicId });

      const saved = await updateVersioned(tx, quotes, quote, expectedVersion, {
        status: "accepted", acceptedSalePublicId: salePublicId, issuerSnapshot: await issuerFor(tx, quote, "accepted"),
      });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "quote", before: quote, after: saved });
      return {
        result: { quoteId: quote.publicId, saleId: salePublicId, status: "accepted" },
      };
    },
  );
});

export const quoteHandlers = {
  "quotes.listQuotes": listQuotes,
  "quotes.getQuote": getQuoteHandler,
  "quotes.upsertQuote": upsertQuote,
  "quotes.updateQuoteStatus": updateQuoteStatus,
  "quotes.deleteQuote": deleteQuote,
  "quotes.convertToSale": convertToSale,
} satisfies RpcTable<RpcHandler>;
