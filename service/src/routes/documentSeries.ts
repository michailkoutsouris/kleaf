// Document series on the business file (spec stories 67-68): each kind of
// business document numbers from its own series, with the owner's prefix and,
// when the series restarts each year, a counter per year of the document's
// date (a business date, so the business time zone decides the year). The
// owner's settings live in settings `documentSeries`; the running numbers in
// invoice_sequences, one row per series (`invoice`, or `invoice/2026` when it
// restarts yearly), allocated in one statement inside the caller's write
// transaction.
import { sql } from "drizzle-orm";

import presetFile from "../../../data/country-presets.json";
import {
  documentNotice,
  formatDocumentNumber,
  type BusinessDocumentKind,
  type DocumentTitles,
} from "../../../src/shared/business-documents";
import { normalizeCountryToAlpha3 } from "../../../src/shared/country";
import type { LocalDb as Db } from "../local/database";
import { invoiceSequences } from "../local/schema";
import { readSettings } from "../local/business-settings";

/** A business file created without a setup has no titles: it takes Other's. */
const FALLBACK_TITLES: DocumentTitles = presetFile.presets.OTHER.documentTitles;

/**
 * The business file's document series, document titles, the validity notice a
 * document issued now carries, business country and whether it has a tax ID.
 */
export async function readDocumentSettings(db: Db) {
  const settings = await readSettings(db);
  return {
    series: settings.documentSeries,
    titles: settings.documentTitles ?? FALLBACK_TITLES,
    notice: documentNotice(settings.documentValidity),
    hasTaxId: settings.taxId != null,
    // A preset's key is the country's two-letter code; Other is no country.
    country: normalizeCountryToAlpha3(settings.country) ? (settings.country as string) : undefined,
  };
}

/** The next number in `kind`'s series for a document dated `issueDate` ("YYYY-MM-DD"). */
export async function allocateDocumentNumber(db: Db, kind: BusinessDocumentKind, issueDate: string) {
  const { series } = await readDocumentSettings(db);
  const { prefix, yearlyReset } = series.find((entry) => entry.kind === kind)!;
  const year = yearlyReset ? issueDate.slice(0, 4) : null;
  const key = year ? `${kind}/${year}` : kind;
  const now = Date.now();
  const [row] = await db
    .insert(invoiceSequences)
    .values({ series: key, lastNumber: 1, createdAt: now })
    .onConflictDoUpdate({
      target: [invoiceSequences.series],
      set: { lastNumber: sql`${invoiceSequences.lastNumber} + 1`, updatedAt: now },
    })
    .returning({ lastNumber: invoiceSequences.lastNumber });
  const sequenceNumber = Number(row!.lastNumber);
  return { series: key, sequenceNumber, documentNumber: formatDocumentNumber(prefix, year, sequenceNumber) };
}
