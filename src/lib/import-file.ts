// Reads a file the person picked for an import: CSV (UTF-8, comma or
// semicolon) through papaparse, or an Excel workbook's first sheet through
// fflate and the platform's XML parser. The file is untrusted input, so it is
// read in the sandboxed window, refused over the size, row or column limits
// before it is fully parsed, and its formulas are kept as text, never run.
// The local service checks the same row and column limits again
// (src/shared/rpc-schemas/customers.ts).
import { strFromU8, unzipSync } from "fflate";
import Papa from "papaparse";

import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { IMPORT_LIMITS } from "@/shared/import-limits";

export { IMPORT_LIMITS };

/** Accepted import file kinds: one list for the file picker's `accept` attribute and `readImportFile`. */
export const IMPORT_FILE_TYPES = [
  { kind: "csv", extension: ".csv", mime: "text/csv" },
  { kind: "xlsx", extension: ".xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
] as const;

export const IMPORT_FILE_ACCEPT = IMPORT_FILE_TYPES.flatMap(({ extension, mime }) => [extension, mime]).join(",");

/** What a workbook's parts may unpack to: a few-MB workbook unpacks to tens of MB. */
const XLSX_UNPACKED_BYTES = 100 * 1024 * 1024;

/** A file the import can't use; its message is shown to the person as it is. */
export class ImportFileError extends Error {}

/** The file's first row as column names, and the rows below it as text cells. */
export type ImportTable = { columns: string[]; rows: string[][] };

const refuse = (message: string, values: Record<string, string | number> = {}) =>
  new ImportFileError(
    t(message, Object.fromEntries(Object.entries(values).map(([name, value]) => [name, typeof value === "number" ? formatNumber(value) : value]))),
  );
const tooManyRows = () =>
  refuse("This file has more than {{rows}} rows. Split it into smaller files and import each one.", {
    rows: IMPORT_LIMITS.rows,
  });
const unreadableWorkbook = () =>
  refuse("This Excel file can't be read. Open it in your spreadsheet app, save it again as .xlsx and choose it again.");

export async function readImportFile(file: File): Promise<ImportTable> {
  const name = file.name.toLowerCase();
  const fileType = IMPORT_FILE_TYPES.find(({ extension }) => name.endsWith(extension));
  if (!fileType) throw refuse("Choose a CSV or Excel (.xlsx) file.");
  if (file.size > IMPORT_LIMITS.bytes) {
    throw refuse("This file is larger than {{size}} MB. Split it into smaller files and import each one.", {
      size: IMPORT_LIMITS.bytes / 1024 / 1024,
    });
  }
  const bytes = await readBytes(file);
  const rows = fileType.kind === "csv" ? readCsv(bytes) : readXlsx(bytes);

  while (rows.length > 0 && rows[rows.length - 1].every((cell) => !cell.trim())) rows.pop();
  if (rows.length - 1 > IMPORT_LIMITS.rows) throw tooManyRows();
  if (rows.some((row) => row.length > IMPORT_LIMITS.columns)) {
    throw refuse("This file has more than {{columns}} columns.", { columns: IMPORT_LIMITS.columns });
  }
  if (rows.length < 2) throw refuse("This file has no rows to import.");
  return { columns: rows[0], rows: rows.slice(1) };
}

const readBytes = (file: Blob) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("The file could not be read."));
    reader.readAsArrayBuffer(file);
  });

function readCsv(bytes: Uint8Array): string[][] {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    throw refuse('This file isn\'t UTF-8 text. In your spreadsheet app, save it as "CSV UTF-8" and choose it again.');
  }
  // The header row tells the separator: column names seldom hold either character.
  const header = text.slice(0, text.search(/\r?\n|$/));
  const delimiter = header.split(";").length > header.split(",").length ? ";" : ",";
  // The header, the row limit and one more, so a longer file stops parsing there.
  const { data, errors } = Papa.parse<string[]>(text, { delimiter, preview: IMPORT_LIMITS.rows + 2 });
  const broken = errors.find((error) => error.type === "Quotes");
  if (broken) throw refuse("Row {{row}} of this file can't be read. Check its quotation marks.", { row: (broken.row ?? 0) + 1 });
  return data;
}

const RELATIONSHIPS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const WORKBOOK_PARTS = /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/;

function readXlsx(bytes: Uint8Array): string[][] {
  let parts: Record<string, Uint8Array>;
  let unpacked = 0;
  try {
    // Only the parts read below are unpacked, and only while their stated sizes stay in bounds.
    parts = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (!WORKBOOK_PARTS.test(name)) return false;
        unpacked += originalSize;
        if (unpacked > XLSX_UNPACKED_BYTES) throw refuse("This Excel file is too large once unpacked.");
        return true;
      },
    });
  } catch (error) {
    throw error instanceof ImportFileError ? error : unreadableWorkbook();
  }
  const text = (path: string) => (parts[path] ? strFromU8(parts[path]) : null);

  const workbook = parseXml(text("xl/workbook.xml"));
  const sheetId = elements(workbook, "sheet")[0]?.getAttributeNS(RELATIONSHIPS, "id");
  const target = elements(parseXml(text("xl/_rels/workbook.xml.rels")), "Relationship")
    .find((relationship) => relationship.getAttribute("Id") === sheetId)
    ?.getAttribute("Target");
  const sheet = target ? text(target.startsWith("/") ? target.slice(1) : `xl/${target}`) : null;
  if (sheet == null) throw unreadableWorkbook();
  if ((sheet.match(/<(?:\w+:)?row[\s/>]/g)?.length ?? 0) > IMPORT_LIMITS.rows + 1) throw tooManyRows();

  const sharedXml = text("xl/sharedStrings.xml");
  const shared = sharedXml == null ? [] : elements(parseXml(sharedXml), "si").map(richText);
  const rows: string[][] = [];
  let rowNumber = 0;
  for (const row of elements(parseXml(sheet), "row")) {
    rowNumber = Number(row.getAttribute("r")) || rowNumber + 1;
    if (rowNumber > IMPORT_LIMITS.rows + 1) throw tooManyRows();
    const cells: string[] = [];
    let column = -1;
    for (const cell of children(row, "c")) {
      column = columnIndex(cell.getAttribute("r")) ?? column + 1;
      if (column >= IMPORT_LIMITS.columns) {
        throw refuse("This file has more than {{columns}} columns.", { columns: IMPORT_LIMITS.columns });
      }
      while (cells.length < column) cells.push("");
      cells[column] = cellText(cell, shared);
    }
    while (rows.length < rowNumber - 1) rows.push([]);
    rows[rowNumber - 1] = cells;
  }
  return rows;
}

function cellText(cell: Element, shared: string[]) {
  const formula = children(cell, "f")[0];
  if (formula) return `=${formula.textContent ?? ""}`;
  const type = cell.getAttribute("t");
  if (type === "inlineStr") return richText(children(cell, "is")[0]);
  const value = children(cell, "v")[0]?.textContent ?? "";
  if (type === "s") return shared[Number(value)] ?? "";
  if (type === "b") return value === "1" ? "TRUE" : "FALSE";
  return value;
}

/** A string item's text: its runs joined, without phonetic hints. */
const richText = (item: Element | undefined) =>
  item
    ? elements(item, "t")
        .filter((node) => node.parentElement?.localName !== "rPh")
        .map((node) => node.textContent ?? "")
        .join("")
    : "";

/** "C12" → 2. */
function columnIndex(reference: string | null) {
  const letters = reference?.match(/^[A-Z]+/)?.[0];
  return letters ? [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1 : null;
}

function parseXml(xml: string | null) {
  // A workbook part never declares a document type; refusing one rules out entity expansion.
  if (xml == null || /<!DOCTYPE/i.test(xml)) throw unreadableWorkbook();
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.getElementsByTagName("parsererror").length > 0) throw unreadableWorkbook();
  return document;
}

const elements = (root: Document | Element, localName: string) => [...root.getElementsByTagNameNS("*", localName)];
const children = (parent: Element, localName: string) => [...parent.children].filter((node) => node.localName === localName);
