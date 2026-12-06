/**
 * Client-side CSV export helper: every CSV the app writes goes through it.
 *
 * Produces UTF-8 CSV with a BOM so Greek text opens correctly in Excel, with
 * RFC 4180 quoting (fields containing the separator, quotes, or newlines are
 * quoted and inner quotes doubled). Numbers are written plain, with the
 * chosen decimal mark; a text cell that begins with a spreadsheet formula
 * trigger (=, +, -, @, tab, carriage return) gets a leading apostrophe so a
 * spreadsheet shows it as text instead of running it (OWASP CSV injection).
 */
import { blockedByDiscreetMode } from "@/lib/discreet-mode";

export type CsvCell = string | number | null | undefined;

/** The field separator and decimal mark the person's spreadsheet or accounting software expects. */
export type CsvFormat = { separator: "," | ";"; decimal: "." | "," };

const CSV_BOM = "\ufeff";
const DEFAULT_FORMAT: CsvFormat = { separator: ",", decimal: "." };
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;
// An amount already written as text ("-20.00"): a number to a spreadsheet, never a formula.
const NUMBER_TEXT = /^-?\d+(\.\d+)?$/;

function escapeCsvField(value: CsvCell, { separator, decimal }: CsvFormat): string {
  if (value === null || value === undefined) {
    return "";
  }
  const text = typeof value === "number"
    ? String(value).replace(".", decimal)
    : FORMULA_TRIGGER.test(value) && !NUMBER_TEXT.test(value) ? `'${value}` : value;
  if (text.includes(separator) || /["\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<CsvCell>>,
  format: CsvFormat = DEFAULT_FORMAT,
): string {
  const lines = [headers, ...rows].map((row) =>
    row.map((cell) => escapeCsvField(cell, format)).join(format.separator),
  );
  // BOM so Excel detects UTF-8 (Greek text renders correctly).
  return `${CSV_BOM}${lines.join("\r\n")}\r\n`;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<CsvCell>>,
  format?: CsvFormat,
): void {
  downloadBlob(filename, new Blob([buildCsvContent(headers, rows, format)], { type: "text/csv;charset=utf-8" }));
}

/** A browser-style download; the desktop app asks where to save it in a native dialog. */
export function downloadBlob(filename: string, blob: Blob): void {
  // Discreet mode: no document or export leaves the app, whatever made it.
  if (blockedByDiscreetMode()) return;
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  }, 1000);
}
