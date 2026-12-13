// Every CSV the app writes goes through buildCsvContent: the accountant export,
// the report builder's CSV and the list exports.
import Papa from "papaparse";
import { describe, expect, it, vi } from "vitest";

import { buildCsvContent, type CsvFormat } from "./csv-export";

const parse = (content: string, separator: string) =>
  Papa.parse<string[]>(content.replace(/^\ufeff/, ""), { delimiter: separator, skipEmptyLines: true }).data;

describe("spreadsheet formula injection", () => {
  it("neutralises text cells that begin with a formula trigger", () => {
    const triggers = ["=1+1", "+30 210 1234567", "-cmd|' /C calc'!A0", "@SUM(A1)", "\tTAB", "\rCR"];

    const [, row] = parse(buildCsvContent(["Text"], [triggers]), ",");

    expect(row).toEqual(["'=1+1", "'+30 210 1234567", "'-cmd|' /C calc'!A0", "'@SUM(A1)", "'\tTAB", "'\rCR"]);
  });

  it("keeps numeric cells, such as a credit note's negative amount, plain numbers", () => {
    // The list exports and the report builder write amounts as fixed-decimal text ("-20.00").
    const [, row] = parse(buildCsvContent(["Net", "Tax", "Total", "Text"], [[-20, -4.8, "-24.80", "Credit note"]]), ",");

    expect(row).toEqual(["-20", "-4.8", "-24.80", "Credit note"]);
  });
});

describe("separators and decimals", () => {
  const formats: CsvFormat[] = [
    { separator: ",", decimal: "." },
    { separator: ",", decimal: "," },
    { separator: ";", decimal: "." },
    { separator: ";", decimal: "," },
  ];
  const rows = [
    ["A-0001", "Acme, LLC", 1234.56, -4.8, 0],
    ["A-0002", 'Say "cheese"; please', 0.1, 24, ""],
  ];

  it.each(formats)("writes files that parse back to the same values with $separator and $decimal", (format) => {
    const content = buildCsvContent(["Document", "Customer", "Net", "Tax", "Note"], rows, format);

    const [header, ...parsed] = parse(content, format.separator);
    expect(header).toEqual(["Document", "Customer", "Net", "Tax", "Note"]);
    const asNumber = (cell: string) => Number(format.decimal === "," ? cell.replace(",", ".") : cell);
    expect(parsed.map((r) => [r[0], r[1], asNumber(r[2]), asNumber(r[3]), r[4] === "0" ? 0 : r[4]])).toEqual(rows);
  });

  it("never confuses a comma decimal with a comma separator", () => {
    const content = buildCsvContent(["Net", "Tax"], [[1234.56, 24]], { separator: ",", decimal: "," });

    expect(content).toContain('"1234,56",24');
    expect(parse(content, ",")[1]).toEqual(["1234,56", "24"]);
  });

  it("writes a semicolon file with comma decimals as accountants' software in much of Europe reads it", () => {
    const content = buildCsvContent(["Net", "Tax"], [[1234.56, 0.5]], { separator: ";", decimal: "," });

    expect(content).toBe("\ufeffNet;Tax\r\n1234,56;0,5\r\n");
  });
});

describe("discreet mode", () => {
  it("lets no export leave the app while it is on", async () => {
    const { downloadCsv } = await import("./csv-export");
    const { setDiscreet } = await import("@/lib/formats");
    // jsdom has no object URLs: a URL class with them stands in, unstubbed after the test.
    const made = vi.fn(() => "blob:made");
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: made, revokeObjectURL: vi.fn() }));
    // The download is the link's click (jsdom cannot navigate).
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      setDiscreet(true);
      downloadCsv("sales.csv", ["Total"], [[12]]);
      expect(clicked).not.toHaveBeenCalled();

      setDiscreet(false);
      downloadCsv("sales.csv", ["Total"], [[12]]);
      expect(clicked.mock.contexts).toEqual([expect.objectContaining({ download: "sales.csv", href: "blob:made" })]);
    } finally {
      setDiscreet(false);
    }
  });
});
