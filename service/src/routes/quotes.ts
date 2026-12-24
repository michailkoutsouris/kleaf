// Quotes/pro-formas on the business file (ADR-0002): non-fiscal sales offers
// with a draft → sent → accepted/declined lifecycle. The owner records the
// customer's answer: declining is a status change, accepting converts the
// quote into a customer sale (./customerSales.ts) in the same write
// transaction and links the two.
import { roundMoney, roundQuantity } from "../../../src/shared/rounding";
import { and, eq, isNull } from "drizzle-orm";

import { buildIssuerSnapshot, SOURCE_PAYMENT_METHOD } from "../../../src/shared/business-documents";
import { customerDisplayName } from "../../../src/shared/customer-name";
import { documentLanguage } from "../../../src/shared/document-wording";
import { lineAmount, type LineTax } from "../../../src/shared/tax-engine";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, PUBLIC_ID_PREFIXES, rePrefixPublicId, safeNormalizePublicId } from "../lib/publicIds";

import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import { customers, productsServices, quoteItems, quotes, type Customer, type Quote, type QuoteItem, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { assertEditable, assertStatusChange } from "../lib/status-change";
import { hasStatus, statusMove } from "../../../src/shared/vocabulary";
import { QUOTE_MACHINE, LOCKED_QUOTE_STATUSES } from "../../../src/shared/vocabularies";
import { createSale, saleView } from "./customerSales";
import { requireIssuer } from "./invoices";
import { allocateDocumentNumber, readDocumentSettings } from "./documentSeries";
import { resolveCustomerPrices } from "./priceLists";
import { readSettings, taxLine } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { assertVersion, findByPublicId, findForUpsert, findLive, requireRecord, softDelete, updateVersioned, recordNotFound, asEntered } from "../local/entity-store";

const money = (v: unknown, currency: string | null | undefined, f = 0) => {
  const n = Number(v);
  return roundMoney(Number.isFinite(n) ? n : f, currency);
};
const qty = (v: unknown, f = 1) => {
  const n = Number(v);
  return Math.max(0, roundQuantity(Number.isFinite(n) ? n : f));
};

/**
 * The issuer a quote prints once it leaves draft for the customer (`sent` or
 * `accepted`): refused while the business profile lacks required details
 * (matching invoices), frozen on that move, and kept through later moves.
 * Declining an unsent draft needs no profile.
 */
async function issuerFor(db: Db, quote: Quote, status: string) {
  if (status === "draft") return null;
  if (quote.issuerSnapshot) return quote.issuerSnapshot;
  if (status === "declined") return null;
  const { profile, country } = await requireIssuer(db);
  return buildIssuerSnapshot(profile, country);
}

async function itemsForQuote(db: Db, quoteId: string): Promise<QuoteItem[]> {
  return db.select().from(quoteItems).where(and(eq(quoteItems.quoteId, quoteId), isNull(quoteItems.deletedAt))).orderBy(asEntered);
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
  if (quote.customerId) {
    const c = await findLive(db, customers, quote.customerId);
    if (c) {
      customerName = customerDisplayName(c) || undefined;
      customerEmail = c.email ?? undefined;
    }
  }
  const items = withItems
    ? (await itemsForQuote(db, quote.publicId)).map((i) => ({
        id: i.publicId,
        catalogItemId: i.catalogItemId ?? undefined,
        name: i.name,
        quantity: i.quantity ?? 0,
        unitPrice: i.unitPrice ?? 0,
        discountAmount: i.discountAmount ?? 0,
        lineTotal: i.lineTotal,
        taxGroupId: i.taxGroupId ?? null,
        netAmount: i.netAmount,
        taxAmount: i.taxAmount,
        taxes: (i.taxes as LineTax[] | null) ?? [],
        notes: i.notes ?? undefined,
      }))
    : undefined;
  return {
    itemNames: itemNames ?? items?.map((i) => i.name) ?? [],
    id: quote.publicId,
    documentNumber: quote.documentNumber ?? undefined,
    customerId: quote.customerId ?? null,
    customerName,
    customerEmail,
    status: quote.status,
    issueDate: quote.issueDate ?? undefined,
    validUntil: quote.validUntil ?? undefined,
    currency: normalizeCurrencyCode(quote.currency),
    subtotal: quote.subtotal ?? 0,
    vatAmount: quote.vatAmount ?? 0,
    discountAmount: quote.discountAmount ?? 0,
    total: quote.total ?? 0,
    notes: quote.notes ?? undefined,
    acceptedSaleId: quote.acceptedSaleId ?? undefined,
    notice: quote.notice ?? null,
    language: quote.language,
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
async function replaceItems(db: Db, quoteId: string, lines: any[], customer: Customer | null, currency: string) {
  const now = Date.now();
  for (const it of await itemsForQuote(db, quoteId)) {
    await db
      .update(quoteItems)
      .set({ deletedAt: now, version: NEXT_VERSION, updatedAt: now })
      .where(eq(quoteItems.id, it.id));
  }
  const taxSettings = (await readSettings(db)).tax;
  const { prices } = await resolveCustomerPrices(db, customer?.publicId, lines);
  let subtotal = 0;
  let vatAmount = 0;
  let discountTotal = 0;
  let total = 0;
  for (const [index, raw] of lines.entries()) {
    const cat = await findLive(db, productsServices, raw.catalogItemId);
    // As a sale's line: a quote sells catalog items, so one that is gone is refused.
    if (!cat) throw new HttpError(404, "Catalog item {{item}} is not available", { item: String(raw.catalogItemId) });
    const quantity = qty(raw.quantity, 1);
    const unitPrice = money(raw.unitPrice ?? prices[index].unitPrice, currency, 0);
    const discountAmount = money(raw.discountAmount ?? 0, currency, 0);
    const amount = lineAmount(quantity, unitPrice, discountAmount, currency);
    const { gross, ...taxed } = taxLine(taxSettings, {
      amount,
      pricesIncludeTax: prices[index].pricesIncludeTax,
      currency,
      groups: [raw.taxGroupId, customer?.taxGroupId, cat.taxGroupId],
    });
    subtotal += taxed.netAmount;
    vatAmount += taxed.taxAmount;
    total += gross;
    discountTotal += discountAmount;
    const publicId = allocatePublicId(db, "quoteItems");
    await db.insert(quoteItems).values({
      publicId,
      ...createStamp(now),
      quoteId,
      catalogItemId: cat.publicId,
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
    subtotal: money(subtotal, currency, 0),
    vatAmount: money(vatAmount, currency, 0),
    discountAmount: money(discountTotal, currency, 0),
    total: money(total, currency, 0),
  };
}

const listQuotes = defineHandler("quotes.listQuotes", async ({ db }) => {
  const rows = await db.select().from(quotes);
  const active = rows
    .filter((r) => r.deletedAt == null)
    .sort((a, b) => (b.issueDate ?? "").localeCompare(a.issueDate ?? "") || b.createdAt - a.createdAt);
  // Every quote's line names in one query, so the list's Products column needs no query per row.
  const allItems = await db.select().from(quoteItems).where(isNull(quoteItems.deletedAt)).orderBy(asEntered);
  const namesByQuote = new Map<string, string[]>();
  for (const it of allItems) {
    namesByQuote.set(it.quoteId, [...(namesByQuote.get(it.quoteId) ?? []), it.name]);
  }
  return Promise.all(active.map((q) => mapQuote(db, q, false, namesByQuote.get(q.publicId) ?? [])));
});

const getQuoteHandler = defineHandler("quotes.getQuote", async ({ db, args }) => {
  const q = await findLive(db, quotes, args.id);
  if (!q) return null;
  return mapQuote(db, q, true);
});

const upsertQuote = defineHandler("quotes.upsertQuote", async ({ pool, session, args }) => {
  const requestedCustomerId = safeNormalizePublicId(args.customerId);
  const requestedId = args.id ? safeNormalizePublicId(args.id) : null;
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      let customer: Customer | null = null;
      if (requestedCustomerId) {
        customer = await findLive(tx, customers, requestedCustomerId);
        if (!customer) throw recordNotFound("customer");
      }
      const customerId = customer?.publicId ?? null;
      const existing = requestedId ? await findForUpsert(tx, quotes, requestedId, expectedVersion) : null;
      assertEditable(QUOTE_MACHINE, existing?.status);
      const now = Date.now();
      const publicId = existing?.publicId ?? requestedId ?? allocatePublicId(tx, "quotes");
      const header = {
        customerId,
        status: existing ? existing.status : "draft",
        issueDate: toOptionalString(args.issueDate) ?? existing?.issueDate ?? session.today,
        validUntil: toOptionalString(args.validUntil),
        currency: normalizeCurrencyCode(args.currency) ?? existing?.currency ?? ((await readSettings(tx)).currency),
        language: documentLanguage(args.language ?? existing?.language, (await readSettings(tx)).documentLanguage),
        notes: toOptionalString(args.notes),
      };
      const itemSnapshot = async () =>
        (await itemsForQuote(tx, publicId)).map((item) => ({
          id: item.publicId,
          catalogItemId: item.catalogItemId,
          name: item.name,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discountAmount: item.discountAmount,
          netAmount: item.netAmount,
          taxAmount: item.taxAmount,
          taxes: item.taxes,
          lineTotal: item.lineTotal,
          taxGroupId: item.taxGroupId,
          notes: item.notes,
        }));
      if (header.validUntil && header.validUntil < header.issueDate) throw new HttpError(400, "A quote cannot expire before its issue date");
      // History keeps the lines with the quote, so undoing an edit puts them back (local/reverse.ts).
      const before = existing ? { ...existing, items: await itemSnapshot() } : null;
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
      const totals = await replaceItems(tx, publicId, args.items, customer, header.currency);
      const saved = await updateVersioned(tx, quotes, base, undefined, totals);
      const after = { ...saved, items: await itemSnapshot() };
      await logEntityActivity({ db: tx, session, args }, before ? { action: "update", entityType: "quote", before, after } : { action: "create", entityType: "quote", before: null, after });
      const result = await mapQuote(tx, saved, true);
      return { result};
    },
  );
});

const updateQuoteStatus = defineHandler("quotes.updateQuoteStatus", async ({ pool, session, args }) => {
  const status = args.status;
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const quote = await requireRecord(tx, quotes, args.id, "quote", expectedVersion);
      assertVersion(quote, expectedVersion);
      if (quote.status === status) return { result: await mapQuote(tx, quote, true) };
      assertStatusChange(QUOTE_MACHINE, quote.status, status, "quote");
      const saved = await updateVersioned(tx, quotes, quote, expectedVersion, { status, issuerSnapshot: await issuerFor(tx, quote, status) });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "quote", before: quote, after: saved });
      return { result: await mapQuote(tx, saved, true) };
    },
  );
});

const deleteQuote = defineHandler("quotes.deleteQuote", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const quote = await findLive(tx, quotes, args.id);
    if (hasStatus(LOCKED_QUOTE_STATUSES, quote?.status)) throw new HttpError(409, "Accepted quotes cannot be deleted");
    await softDelete({ db: tx, session, args }, quotes, { id: args.id, expectedVersion, entityType: "quote" });
    return { result: { success: true } };
  }));

/**
 * Accept a quote: create a customer sale from its lines and stamp the quote
 * accepted, linked to the sale. Idempotent: an already-accepted quote returns
 * its sale, whatever the client mutation id.
 */
/**
 * Whether a quoted price had its tax in it, as its line was taxed then: the customer accepted that total, whatever
 * their price list or the business says of prices since. A line without tax does not tell.
 */
const quotedWithTax = ({ unitPrice, quantity, discountAmount, netAmount, taxAmount }: QuoteItem, currency: string | null) =>
  taxAmount ? netAmount !== roundMoney(unitPrice * quantity - (discountAmount ?? 0), currency) : undefined;

const convertToSale = defineHandler("quotes.convertToSale", async ({ pool, session, args }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const quote = await requireRecord(tx, quotes, args.id, "quote", expectedVersion);
      assertVersion(quote, expectedVersion);
      if (quote.status === "accepted" && quote.acceptedSaleId) {
        return {
          result: { quoteId: quote.publicId, saleId: quote.acceptedSaleId, status: "accepted", sale: await saleView(tx, quote.acceptedSaleId) },
        };
      }
      if (statusMove(QUOTE_MACHINE, quote.status, "accepted") !== "action") {
        throw new HttpError(409, "A {{record}} cannot move from {{from}} to {{to}}", {
          record: "quote",
          from: quote.status ?? "",
          to: "accepted",
        });
      }

      const lineItems = (await itemsForQuote(tx, quote.publicId)).filter((item) => item.catalogItemId);
      if (lineItems.length === 0) throw new HttpError(409, "The quote has no catalog-linked items to sell");

      // The canonical sale save, inside this transaction, so stock, the
      // customer's totals, the sale and the quote's link commit or roll back together.
      const salePublicId = rePrefixPublicId(quote.publicId, PUBLIC_ID_PREFIXES.customerSales);
      await createSale(tx, session, {
        id: salePublicId,
        clientMutationId: args.clientMutationId,
        customerId: quote.customerId ?? undefined,
        date: toOptionalString(args.saleDate) ?? session.today,
        paymentMethod: args.paymentMethod ?? SOURCE_PAYMENT_METHOD.quote,
        paymentStatus: "unpaid",
        items: lineItems.map((item) => ({
          catalogItemId: item.catalogItemId,
          quantity: item.quantity ?? 1,
          unitPrice: item.unitPrice ?? 0,
          pricesIncludeTax: quotedWithTax(item, quote.currency),
          discountAmount: item.discountAmount ?? 0,
          taxGroupId: item.taxGroupId ?? undefined,
          notes: item.notes ?? undefined,
        })),
      }, { source: { type: "quote", id: quote.publicId }, currency: quote.currency });

      const saved = await updateVersioned(tx, quotes, quote, expectedVersion, {
        status: "accepted", acceptedSaleId: salePublicId, issuerSnapshot: await issuerFor(tx, quote, "accepted"),
      });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "quote", before: quote, after: saved });
      return {
        result: { quoteId: quote.publicId, saleId: salePublicId, status: "accepted", sale: await saleView(tx, salePublicId) },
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
