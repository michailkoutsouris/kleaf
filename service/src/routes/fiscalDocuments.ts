// Recorded fiscal documents on the business file (spec stories 73 and 74): a
// tax document the owner issued outside the app (through the tax authority's
// own app, a provider or a fiscal device), recorded by its channel, number and
// authority mark against the sale or business document it covers. The owner
// enters it and nothing verifies it; the app transmits nothing and never
// prints any of it on its own documents.
import { and, eq, isNull } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { allocatePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
import { customerSales, fiscalDocuments, invoices, type FiscalDocument } from "../local/schema";
import { HttpError } from "../session";
import type { LocalRpcHandler as RpcHandler, LocalSession } from "./types";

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

async function findByPublicId(db: Db, publicId: unknown) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const [row] = await db.select().from(fiscalDocuments)
    .where(and(eq(fiscalDocuments.publicId, norm))).limit(1);
  return row ?? null;
}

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

const mutation = (operationName: string, args: Record<string, any>) => ({
  operationName,
  clientMutationId: String(args.clientMutationId ?? ""),
  request: args,
  expectedVersion: args.expectedVersion,
  versionPolicy: "optional" as const,
});

const touched = (row: FiscalDocument) => ({ });

/** The live records covering a sale or a business document, oldest first. */
const listFiscalDocuments: RpcHandler = async ({ db, session, args }) => {
  const saleId = safeNormalizePublicId(args.saleId);
  const invoiceId = safeNormalizePublicId(args.invoiceId);
  const rows = await db.select().from(fiscalDocuments).where(and(
    isNull(fiscalDocuments.deletedAt),
    ...(saleId ? [eq(fiscalDocuments.customerSalePublicId, saleId)] : []),
    ...(invoiceId ? [eq(fiscalDocuments.invoicePublicId, invoiceId)] : []),
  ));
  return rows.sort((l, r) => l.createdAt - r.createdAt).map(mapFiscalDocument);
};

const upsertFiscalDocument: RpcHandler = async ({ pool, session, args }) =>
  runMutation({ pool, ...mutation("fiscalDocuments.upsertFiscalDocument", args) }, async ({ tx, expectedVersion }) => {
    const fields = {
      channel: String(args.channel),
      documentNumber: String(args.documentNumber).trim(),
      authorityMark: String(args.authorityMark).trim(),
    };
    const existing = args.id ? await findByPublicId(tx, args.id) : null;
    const now = Date.now();
    let saved: FiscalDocument;
    if (existing) {
      // An edit keeps what the record covers.
      const rows = await tx.update(fiscalDocuments).set({
        ...fields,
        updatedAt: now,
        version: atomicVersionIncrement(fiscalDocuments.version),
      }).where(and(
        eq(fiscalDocuments.publicId, existing.publicId),
        eq(fiscalDocuments.version, expectedVersion ?? existing.version),
        isNull(fiscalDocuments.deletedAt),
      )).returning();
      saved = await resolveConditionalWrite({
        updated: rows,
        expectedVersion: expectedVersion ?? existing.version,
        loadCurrent: () => findByPublicId(tx, existing.publicId),
        safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }),
      });
    } else {
      const covered = await resolveCovered(tx, args);
      const publicId = safeNormalizePublicId(args.id)
        ?? await allocatePublicId("fiscalDocuments", async (c) => (await findByPublicId(tx, c)) != null);
      await tx.insert(fiscalDocuments).values({
        publicId,
        createdAt: now,
        ...buildCreateSyncFields({ now }),
        ...fields,
        ...covered,
      });
      saved = (await findByPublicId(tx, publicId))!;
    }
    await logEntityActivity(
      { db: tx, session, args },
      existing
        ? { action: "update", entityType: "fiscal_document", before: existing, after: saved }
        : { action: "create", entityType: "fiscal_document", before: null, after: saved },
    );
    return { result: mapFiscalDocument(saved), ...touched(saved) };
  });

const deleteFiscalDocument: RpcHandler = async ({ pool, session, args }) =>
  runMutation({ pool, ...mutation("fiscalDocuments.deleteFiscalDocument", args) }, async ({ tx, expectedVersion }) => {
    const existing = await findByPublicId(tx, args.id);
    const result = { success: true };
    if (!existing) throw new HttpError(404, "Fiscal document not found");
    if (existing.deletedAt != null) return { result, ...touched(existing) };
    const now = Date.now();
    const rows = await tx.update(fiscalDocuments).set({
      deletedAt: now,
      updatedAt: now,
      version: atomicVersionIncrement(fiscalDocuments.version),
    }).where(and(
      eq(fiscalDocuments.publicId, existing.publicId),
      eq(fiscalDocuments.version, expectedVersion ?? existing.version),
      isNull(fiscalDocuments.deletedAt),
    )).returning();
    await resolveConditionalWrite({
      updated: rows,
      expectedVersion: expectedVersion ?? existing.version,
      loadCurrent: () => findByPublicId(tx, existing.publicId),
      safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }),
    });
    await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "fiscal_document", before: existing, after: null });
    return { result, ...touched(existing) };
  });

export const fiscalDocumentHandlers: Record<string, RpcHandler> = {
  "fiscalDocuments.listFiscalDocuments": listFiscalDocuments,
  "fiscalDocuments.upsertFiscalDocument": upsertFiscalDocument,
  "fiscalDocuments.deleteFiscalDocument": deleteFiscalDocument,
};

export const fiscalDocumentMutations = [
  "fiscalDocuments.upsertFiscalDocument",
  "fiscalDocuments.deleteFiscalDocument",
];
