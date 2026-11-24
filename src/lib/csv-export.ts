/**
 * Client-side CSV export helper.
 *
 * Produces UTF-8 CSV with a BOM so Greek text opens correctly in Excel, with
 * RFC 4180 quoting (fields containing commas, quotes, or newlines are quoted
 * and inner quotes doubled). Download uses the same Blob + hidden anchor
 * pattern as `downloadBlob` in src/lib/calendar-export.ts (not exported there).
 */

type CsvCell = string | number | null | undefined;

const CSV_BOM = "\ufeff";

function escapeCsvField(value: CsvCell): string {
  if (value === null || value === undefined) {
    return "";
  }
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<CsvCell>>,
): string {
  const lines = [headers, ...rows].map((row) =>
    row.map(escapeCsvField).join(","),
  );
  // BOM so Excel detects UTF-8 (Greek text renders correctly).
  return `${CSV_BOM}${lines.join("\r\n")}\r\n`;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<CsvCell>>,
): void {
  const blob = new Blob([buildCsvContent(headers, rows)], {
    type: "text/csv;charset=utf-8",
  });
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
