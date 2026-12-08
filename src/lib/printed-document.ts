// A document the owner hands a customer (an invoice, a quote, a payment
// reminder, an appointment confirmation) as one view model: what it prints and
// how it leaves the app. Each kind builds one (invoice-document.ts,
// quote-document.ts, reminder-document.ts, appointment-confirmation.ts), and the
// one renderer pair draws it: DocumentSheet on screen and on paper, DocumentPdf
// as the PDF (src/components/documents/). So the preview, the printout and the
// PDF can't drift apart.

export type DocumentRow = [label: string, value: string];

export type DocumentParty = {
  title: string;
  name: string;
  /** Plain lines under the name: the address, an email. */
  lines: string[];
  /** Printed with their labels in capitals: tax ID, tax office, … */
  details: DocumentRow[];
};

export type DocumentLine = {
  name: string;
  notes: string[];
  quantity: string;
  /** Empty on a document with no prices (a delivery note). */
  unitPrice?: string;
  total?: string;
};

/** The PDF's file name and the email draft that goes with it. */
export type DocumentDraft = { fileName: string; to: string; subject: string; body: string };

type DocumentBase = DocumentDraft & {
  title: string;
  /** The PDF's author: the business; the PDF says "kleaf" when there is none. */
  author?: string;
};

/** A business document: header facts, the two parties, lines and totals. */
export type SheetDocument = DocumentBase & {
  layout: "sheet";
  /** The validity notice on top of every page; empty for none. */
  notice: string;
  /** A stamp across the page (a cancelled document's). */
  stamp?: string;
  facts: DocumentRow[];
  /** A reference printed large beside the facts (the source record). */
  badge?: string;
  parties: DocumentParty[];
  /** The line table's headings; no price headings on a document with no prices. */
  columns: { item: string; quantity: string; unitPrice?: string; total?: string };
  lines: DocumentLine[];
  /** Footer facts: the source, payment, transport, bank details. */
  details: DocumentRow[];
  notes?: string;
  totals: DocumentRow[];
  total?: DocumentRow;
  /** The total in words, under its label. */
  words?: DocumentRow;
};

/** A letter: a heading line, the title, a greeting, its text and a box of facts. */
export type LetterDocument = DocumentBase & {
  layout: "letter";
  heading?: string;
  greeting?: string;
  paragraphs: string[];
  details: DocumentRow[];
};

export type PrintedDocument = SheetDocument | LetterDocument;

/** The parts that have text, trimmed and joined. */
export const joined = (parts: Array<string | null | undefined>, separator = " ") =>
  parts.map((part) => part?.trim()).filter(Boolean).join(separator);

/** A PDF file name from a title, without the characters a file name can't have. */
export const pdfFileName = (title: string) => `${joined(title.replace(/[\\/:*?"<>|]/g, " ").split(/\s+/))}.pdf`;

/** Rows whose value is missing are left out. */
export const presentRows = (rows: Array<[string, string | null | undefined | false]>): DocumentRow[] =>
  rows.filter((row): row is DocumentRow => Boolean(row[1]));
