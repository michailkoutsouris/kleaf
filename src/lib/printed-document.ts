// A document the owner hands a customer (an invoice, a quote, a payment
// reminder or statement, an appointment confirmation, a repair estimate), keeps
// in the workshop (a job card) or sticks on goods (a label), as one view model:
// what it prints and how it leaves the app. Each kind builds one
// (invoice-document.ts, quote-document.ts, reminder-document.ts,
// statement-document.ts, appointment-confirmation.ts, repair-order-documents.ts,
// label-document.ts), and the one renderer pair draws it: DocumentSheet on
// screen and on paper, DocumentPdf as the PDF (src/components/documents/). So
// the preview, the printout and the PDF can't drift apart.

export type DocumentRow = [label: string, value: string];

export type DocumentParty = {
  title: string;
  name: string;
  /** Plain lines under the name: the address, an email. */
  lines: string[];
  /** Printed with their labels in capitals: tax ID, tax office, … */
  details: DocumentRow[];
};

type DocumentLine = {
  /** A statement's: the entry's day. */
  date?: string;
  name: string;
  notes: string[];
  quantity?: string;
  /** Empty on a document with no prices (a delivery note). */
  unitPrice?: string;
  total?: string;
  /** A statement's figures or a job card's hours, one per `columns.amounts`. */
  amounts?: string[];
};

/** The PDF's file name and the email draft that goes with it. */
type DocumentDraft = { fileName: string; to: string; subject: string; body: string };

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
  columns: { date?: string; item: string; quantity?: string; unitPrice?: string; total?: string; amounts?: string[] };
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

/** An item's label, `copies` times, one on each page of a label printer. */
export type LabelsDocument = DocumentBase & {
  layout: "labels";
  name: string;
  price?: string;
  /** The barcode's bars, as an SVG path on the LABEL.bars grid (paper.ts). */
  bars: string;
  /** The barcode as people read it. */
  code: string;
  copies: number;
};

export type PrintedDocument = SheetDocument | LetterDocument | LabelsDocument;

/** The parts that have text, trimmed and joined. */
export const joined = (parts: Array<string | null | undefined>, separator = " ") =>
  parts.map((part) => part?.trim()).filter(Boolean).join(separator);

/** Rows whose value is missing are left out. */
export const presentRows = (rows: Array<[string, string | null | undefined | false]>): DocumentRow[] =>
  rows.filter((row): row is DocumentRow => Boolean(row[1]));
