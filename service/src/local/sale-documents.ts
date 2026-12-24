// The one invoice or receipt a sale has, whichever record it was made from: the sale itself, or the
// repair, rental or listing that recorded it. Making one, issuing a draft, removing one and undoing
// a removal all ask here. A file from 1.0.4 may hold two of one sale, and keeps both.
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";

import { DOCUMENT_ISSUE_KINDS } from "../../../src/shared/vocabularies";
import type { LocalDb } from "./database";
import { fiscalDocuments, invoices, type Invoice } from "./schema";

const ofSale = (salePublicId: string) => and(eq(invoices.sourceSaleId, salePublicId), inArray(invoices.documentKind, DOCUMENT_ISSUE_KINDS.values));

/** A sale's live invoices and receipts, a numbered one before any draft. */
export const saleDocuments = (db: LocalDb, salePublicId: string): Invoice[] =>
  db.select().from(invoices).where(and(ofSale(salePublicId), isNull(invoices.deletedAt), isNull(invoices.cancelledAt))).all()
    .sort((left, right) => Number(left.documentNumber == null) - Number(right.documentNumber == null));

/** The tax documents the person recorded against a sale's drafts that are gone cover the document it has now, where they are seen. */
export function handOverRecords(db: LocalDb, salePublicId: string) {
  const [document] = saleDocuments(db, salePublicId);
  if (!document) return;
  const removed = db.select({ id: invoices.publicId }).from(invoices).where(and(ofSale(salePublicId), isNotNull(invoices.deletedAt), isNull(invoices.documentNumber)));
  db.update(fiscalDocuments).set({ invoiceId: document.publicId }).where(inArray(fiscalDocuments.invoiceId, removed)).run();
}
