// Document series on the business file (spec stories 67-68): each kind of
// business document numbers from its own series, with the owner's prefix and,
// when the series restarts each year, a counter per year of the document's
// date (a business date, so the business time zone decides the year). The
// owner's settings live in settings `documentSeries`; the running numbers in
// invoice_sequences, one row per series (`invoice`, or `invoice/2026` when it
// restarts yearly), allocated in one statement inside the caller's write
// transaction.
import { eq, sql } from "drizzle-orm";

import presetFile from "../../../data/country-presets.json";
import {
  documentNotice,
  formatDocumentNumber,
  readDocumentSeries,
  type BusinessDocumentKind,
  type DocumentTitles,
  type DocumentValidity,
} from "../../../src/shared/business-documents";
import type { LocalDb as Db } from "../local/database";
import { invoiceSequences, settings } from "../local/schema";

/** A business file from before setup asked for a country has no titles: it takes Other's. */
const FALLBACK_TITLES: DocumentTitles = presetFile.presets.OTHER.documentTitles;

/**
 * The business file's document series, document titles, the validity notice a
 * document issued now carries, business country and whether it has a tax ID.
 */
export async function readDocumentSettings(db: Db, organizationId: string) {
  const [row] = await db.select({ data: settings.data }).from(settings).where(eq(settings.organizationId, organizationId)).limit(1);
  const data = (row?.data ?? {}) as {
    documentSeries?: unknown;
    documentTitles?: DocumentTitles | null;
    documentValidity?: DocumentValidity | null;
    taxId?: unknown;
    country?: unknown;
  };
  return {
    series: readDocumentSeries(data.documentSeries),
    titles: data.documentTitles ?? FALLBACK_TITLES,
    notice: documentNotice(data.documentValidity),
    hasTaxId: data.taxId != null,
    // A preset's key is the country's two-letter code; Other has none.
    country: typeof data.country === "string" && /^[A-Z]{2}$/.test(data.country) ? data.country : undefined,
  };
}

/** The next number in `kind`'s series for a document dated `issueDate` ("YYYY-MM-DD"). */
export async function allocateDocumentNumber(db: Db, organizationId: string, kind: BusinessDocumentKind, issueDate: string) {
  const { series } = await readDocumentSettings(db, organizationId);
  const { prefix, yearlyReset } = series.find((entry) => entry.kind === kind)!;
  const year = yearlyReset ? issueDate.slice(0, 4) : null;
  const key = year ? `${kind}/${year}` : kind;
  const now = Date.now();
  const [row] = await db
    .insert(invoiceSequences)
    .values({ organizationId, series: key, lastNumber: 1, createdAt: now })
    .onConflictDoUpdate({
      target: [invoiceSequences.organizationId, invoiceSequences.series],
      set: { lastNumber: sql`${invoiceSequences.lastNumber} + 1`, updatedAt: now },
    })
    .returning({ lastNumber: invoiceSequences.lastNumber });
  const sequenceNumber = Number(row!.lastNumber);
  return { series: key, sequenceNumber, documentNumber: formatDocumentNumber(prefix, year, sequenceNumber) };
}
