import { strToU8, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import { IMPORT_LIMITS, ImportFileError, readImportFile } from "./import-file";

// jsdom's TextEncoder hands back another realm's Uint8Array, which fflate's zipSync takes for a folder.
const bytes = (text: string) => new Uint8Array(strToU8(text));
const csvFile = (text: string | Uint8Array<ArrayBuffer>, name = "customers.csv") => new File([text], name, { type: "text/csv" });

/** A workbook laid out as Excel writes one: shared strings, a formula with its cached value, a gap. */
function xlsxFile(sheetRows: string, name = "customers.xlsx", { strings = [] as string[] } = {}) {
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const rel = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const zip = zipSync({
    "[Content_Types].xml": bytes("<Types/>"),
    "xl/workbook.xml": bytes(
      `<workbook ${ns} ${rel}><sheets><sheet name="Customers" sheetId="1" r:id="rId3"/><sheet name="Other" sheetId="2" r:id="rId1"/></sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": bytes(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet2.xml"/>' +
        "</Relationships>",
    ),
    "xl/sharedStrings.xml": bytes(
      `<sst ${ns}>${strings.map((s) => `<si><t>${s}</t></si>`).join("")}<si><r><t>Rich </t></r><r><t>text</t></r></si></sst>`,
    ),
    "xl/worksheets/sheet1.xml": bytes(`<worksheet ${ns}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Wrong sheet</t></is></c></row></sheetData></worksheet>`),
    "xl/worksheets/sheet2.xml": bytes(`<worksheet ${ns}><sheetData>${sheetRows}</sheetData></worksheet>`),
  });
  return new File([zip as Uint8Array<ArrayBuffer>], name);
}

describe("reading an import file", () => {
  it("reads a comma-separated UTF-8 file: the first row names the columns", async () => {
    const table = await readImportFile(csvFile('Name,City\n"Konstantinou, Anna",Αθήνα\n"Lund ""BL"" Bertil",Malmö\n'));
    expect(table).toEqual({
      columns: ["Name", "City"],
      rows: [
        ["Konstantinou, Anna", "Αθήνα"],
        ['Lund "BL" Bertil', "Malmö"],
      ],
    });
  });

  it("reads a semicolon-separated file with a byte-order mark", async () => {
    const table = await readImportFile(csvFile("\uFEFFName;Notes\r\nChloe Martin;Paris, 3e\r\n"));
    expect(table).toEqual({ columns: ["Name", "Notes"], rows: [["Chloe Martin", "Paris, 3e"]] });
  });

  it("refuses a file that is not UTF-8 text", async () => {
    const windows1253 = new Uint8Array([0x4e, 0x61, 0x6d, 0x65, 0x0a, 0xc1, 0xed, 0xed, 0xe1]); // "Name\nΑννα"
    await expect(readImportFile(csvFile(windows1253))).rejects.toThrow(/UTF-8/);
  });

  it("reads the workbook's first sheet: shared, rich and inline strings, numbers, and gaps kept as blank rows", async () => {
    const table = await readImportFile(
      xlsxFile(
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
          '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>6912345678</v></c><c r="C2" t="inlineStr"><is><t>Inline</t></is></c></row>' +
          '<row r="4"><c r="B4" t="b"><v>1</v></c></row>',
        "customers.xlsx",
        { strings: ["Name", "Notes"] },
      ),
    );
    expect(table).toEqual({
      columns: ["Name", "", "Notes"],
      rows: [
        ["Rich text", "6912345678", "Inline"],
        [],
        ["", "TRUE"],
      ],
    });
  });

  it("reads a formula as its text and never takes its result", async () => {
    const table = await readImportFile(
      xlsxFile(
        '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row>' +
          '<row r="2"><c r="A2" t="str"><f>CONCAT("Anna"," ","K")</f><v>Anna K</v></c></row>' +
          '<row r="3"><c r="A3"><f>1+1</f><v>2</v></c></row>',
      ),
    );
    expect(table.rows).toEqual([['=CONCAT("Anna"," ","K")'], ["=1+1"]]);
  });

  it("refuses a file over the size limit without reading it", async () => {
    const file = csvFile("Name\n");
    Object.defineProperty(file, "size", { value: IMPORT_LIMITS.bytes + 1 });
    const read = vi.spyOn(FileReader.prototype, "readAsArrayBuffer");

    await expect(readImportFile(file)).rejects.toThrow(ImportFileError);
    await expect(readImportFile(file)).rejects.toThrow(/5 MB/);
    expect(read).not.toHaveBeenCalled();
  });

  it("refuses a CSV file over the row limit", async () => {
    const rows = Array.from({ length: IMPORT_LIMITS.rows + 1 }, (_, i) => `Customer ${i}`).join("\n");
    await expect(readImportFile(csvFile(`Name\n${rows}\n`))).rejects.toThrow(/5,000 rows/);
    // Exactly at the limit, with the usual final line break, is fine.
    const atLimit = Array.from({ length: IMPORT_LIMITS.rows }, (_, i) => `Customer ${i}`).join("\n");
    expect((await readImportFile(csvFile(`Name\n${atLimit}\n`))).rows).toHaveLength(IMPORT_LIMITS.rows);
  });

  it("refuses a workbook over the row limit before parsing its sheet", async () => {
    const rows = Array.from({ length: IMPORT_LIMITS.rows + 2 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`);
    const parse = vi.spyOn(DOMParser.prototype, "parseFromString");

    await expect(readImportFile(xlsxFile(rows.join("")))).rejects.toThrow(/5,000 rows/);
    expect(parse.mock.calls.filter(([xml]) => xml.includes("<sheetData>"))).toEqual([]);
  });

  it("refuses a workbook whose rows sit far below the limit's last row", async () => {
    await expect(readImportFile(xlsxFile('<row r="1000000"><c r="A1000000"><v>1</v></c></row>'))).rejects.toThrow(/5,000 rows/);
  });

  it("refuses other kinds of file and a damaged workbook", async () => {
    await expect(readImportFile(new File(["x"], "customers.xls"))).rejects.toThrow(/CSV or Excel/);
    await expect(readImportFile(new File(["not a zip"], "customers.xlsx"))).rejects.toThrow(/can't be read/);
  });
});
