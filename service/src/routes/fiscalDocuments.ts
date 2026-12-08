// Recorded fiscal documents on the business file (spec stories 73 and 74): a
// tax document the owner issued outside the app (through the tax authority's
// own app, a provider or a fiscal device), recorded by its channel, number and
// authority mark against the sale or business document it covers. The owner
// enters it and nothing verifies it; the app transmits nothing and never
// prints any of it on its own documents.
import { and, eq, isNull } from "drizzle-orm";

import { allocatePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { findForUpsert, softDelete, updateVersioned } from "../local/entity-store";
import { runMutation } from "../local/mutations";
import { customerSales, fiscalDocuments, invoices, type FiscalDocument } from "../local/schema";
import { HttpError } from "../session";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";

const mapFiscalDocument = (row: FiscalDocument) => ({
  id: row.publicId,
  channel: row.channel,
  documentNumber: row.documentNumber,
  authorityMark: row.authorityMark,
  saleId: row.customerSalePublicId ?? null,
  invoiceId: row.invoicePublicId ?? null,
  version: row.version,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt ?? row.createdAt,
});

/** What a new record covers: a live sale or a live business document, by public id. */
async function resolveCovered(db: Db, args: Record<string, any>) {
  const saleId = safeNormalizePublicId(args.saleId);
  const invoiceId = safeNormalizePublicId(args.invoiceId);
  if (saleId) {
    const [sale] = await db.select().from(customerSales)
      .where(and(eq(customerSales.publicId, saleId), isNull(customerSales.deletedAt))).limit(1);
    if (!sale) throw new HttpError(404, "Customer sale not found");
    return { customerSalePublicId: sale.publicId, invoicePublicId: null };
  }
  if (invoiceId) {
    const [invoice] = await db.select().from(invoices)
      .where(and(eq(invoices.publicId, invoiceId), isNull(invoices.deletedAt))).limit(1);
    if (!invoice) throw new HttpError(404, "Invoice not found");
    return { customerSalePublicId: null, invoicePublicId: invoice.publicId };
  }
  throw new HttpError(400, "Choose the sale or business document the fiscal document covers");
}

/** The live records covering a sale or a business document, oldest first. */
const listFiscalDocuments = defineHandler(async ({ db, args }) => {
  const saleId = safeNormalizePublicId(args.saleId);
  const invoiceId = safeNormalizePublicId(args.invoiceId);
  const rows = await db.select().from(fiscalDocuments).where(and(
    isNull(fiscalDocuments.deletedAt),
    ...(saleId ? [eq(fiscalDocuments.customerSalePublicId, saleId)] : []),
    ...(invoiceId ? [eq(fiscalDocuments.invoicePublicId, invoiceId)] : []),
  ));
  return rows.sort((l, r) => l.createdAt - r.createdAt).map(mapFiscalDocument);
});

const upsertFiscalDocument = defineHandler(async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const fields = {
      channel: String(args.channel),
      documentNumber: String(args.documentNumber).trim(),
      authorityMark: String(args.authorityMark).trim(),
    };
    const existing = await findForUpsert(tx, fiscalDocuments, args.id, expectedVersion);
    let saved: FiscalDocument;
    if (existing) {
      // An edit keeps what the record covers.
      saved = await updateVersioned(tx, fiscalDocuments, existing, expectedVersion, fields);
    } else {
      const covered = await resolveCovered(tx, args);
      const now = Date.now();
      [saved] = await tx.insert(fiscalDocuments).values({
        publicId: safeNormalizePublicId(args.id) ?? allocatePublicId(tx, "fiscalDocuments"),
        createdAt: now,
        ...buildCreateSyncFields({ now }),
        ...fields,
        ...covered,
      }).returning();
    }
    await logEntityActivity(
      { db: tx, session, args },
      existing
        ? { action: "update", entityType: "fiscal_document", before: existing, after: saved }
        : { action: "create", entityType: "fiscal_document", before: null, after: saved },
    );
    return { result: mapFiscalDocument(saved) };
  }));

const deleteFiscalDocument = defineHandler(async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, fiscalDocuments, {
      id: args.id,
      expectedVersion,
      what: "Fiscal document",
      entityType: "fiscal_document",
    });
    return { result: { success: true } };
  }));

export const fiscalDocumentHandlers = {
  "fiscalDocuments.listFiscalDocuments": listFiscalDocuments,
  "fiscalDocuments.upsertFiscalDocument": upsertFiscalDocument,
  "fiscalDocuments.deleteFiscalDocument": deleteFiscalDocument,
} satisfies RpcTable<RpcHandler>;
