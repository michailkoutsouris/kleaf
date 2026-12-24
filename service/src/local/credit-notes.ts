// How much of a sale's invoice is credited, and by what: one credit note for all of it, or one for
// each return of its sale, never both and never more than was invoiced. Issuing one, issuing its
// draft and undoing its removal all ask here.
import { and, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";

import { HttpError } from "../lib/rpc-error";
import { roundMoney } from "../../../src/shared/rounding";
import type { LocalDb } from "./database";
import { invoices, saleReturns, type Invoice } from "./schema";

/**
 * The credit notes that stand against a document, or against one of the same sale that was cancelled
 * or removed: what is issued in its place is credited by what credited it. A second live document of
 * the sale, which only a file from 1.0.4 holds, has credit notes of its own.
 */
function creditNotesOf(db: LocalDb, document: Pick<Invoice, "publicId" | "sourceSaleId">): Invoice[] {
  const replaced = document.sourceSaleId
    ? db.select({ id: invoices.publicId }).from(invoices).where(and(eq(invoices.sourceSaleId, document.sourceSaleId), or(isNotNull(invoices.deletedAt), isNotNull(invoices.cancelledAt)))).all().map(({ id }) => id)
    : [];
  const documents = [document.publicId, ...replaced];
  return db.select().from(invoices).where(and(inArray(invoices.relatedInvoiceId, documents), eq(invoices.documentKind, "credit_note"), isNull(invoices.deletedAt), isNull(invoices.cancelledAt))).all();
}

const creditsAll = (note: Pick<Invoice, "sourceType">) => note.sourceType === "invoice_credit";

/** Whether nothing more of a document can be credited: a credit note for all of it stands. */
export const isCredited = (db: LocalDb, document: Pick<Invoice, "publicId" | "sourceSaleId">) => creditNotesOf(db, document).some(creditsAll);

/** Refuses a credit note for `amount` of a document (`all` of it, or what a return brought back) beside the ones that stand; `self` is the note itself when it is stored. */
export function assertCreditable(db: LocalDb, document: Invoice, { all, amount, self }: { all: boolean; amount: number; self?: string }) {
  const standing = creditNotesOf(db, document).filter((note) => note.publicId !== self);
  if (standing.some(creditsAll)) throw new HttpError(409, "All of this document is credited already");
  if (all && standing.length > 0) throw new HttpError(409, "Items of this document were returned and credited. Credit the rest by recording what else comes back");
  const credited = standing.reduce((total, note) => total + note.totals.grossAmount, 0);
  if (!all && roundMoney(credited + amount, document.currency) > document.totals.grossAmount) {
    throw new HttpError(409, "{{document}} was issued for less than what came back, so it cannot be credited for it", { document: document.documentNumber ?? document.publicId });
  }
}

/** Refuses a stored credit note that no longer fits, as its draft is issued or an undo brings it back. */
export function assertStillCredits(db: LocalDb, publicId: string) {
  const note = db.select().from(invoices).where(eq(invoices.publicId, publicId)).get();
  if (note?.documentKind !== "credit_note" || note.cancelledAt != null || !note.relatedInvoiceId) return;
  if (note.sourceType === "sale_return" && !db.select().from(saleReturns).where(and(eq(saleReturns.publicId, note.sourceId), isNull(saleReturns.deletedAt))).get()) {
    throw new HttpError(409, "The return this credit note is for was deleted");
  }
  const document = db.select().from(invoices).where(eq(invoices.publicId, note.relatedInvoiceId)).get();
  if (!document || document.deletedAt != null || document.cancelledAt != null) throw new HttpError(409, "Cancelled documents cannot be credited");
  assertCreditable(db, document, { all: creditsAll(note), amount: note.totals.grossAmount, self: note.publicId });
}
