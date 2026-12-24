// @vitest-environment node
// A document that fits on one sheet of paper is one page, its totals under its lines, and what it says prints in the embedded font.
import { describe, expect, it } from "vitest";

import "@/test/pdf-fonts";
import { renderDocumentPdf } from "@/components/documents/DocumentPdf";
import type { SheetDocument } from "@/lib/printed-document";
import { formatDocumentMoney } from "@/shared/document-format";
import { readPdf } from "@/test/pdf-text";

/** As full an invoice as its fields make it, with `count` lines. */
const invoice = (count: number): SheetDocument => ({
  layout: "sheet", title: "Invoice INV-00001", notice: "Not a tax document", badge: "SAL-86IEIWBS",
  facts: [["Serial Number", "1"], ["Issue date", "01/01/2026"], ["Due date", "01/02/2026"], ["Currency", "EUR"]],
  parties: ["Billed By", "Billed To"].map((title) => ({ title, name: "Kleaf Workshop", lines: ["Ermou 1, 10563 Athens", "shop@example.com"], details: [["VAT / Tax ID", "094014201"], ["Tax office", "A Athens"], ["Profession", "Repairs"]] })),
  columns: { item: "Item", quantity: "Qty", unitPrice: "Price", total: "Total" },
  lines: Array.from({ length: count }, (_, index) => ({ name: `Service ${index + 1}`, notes: ["VAT 24%"], quantity: "1 piece", unitPrice: "€10.00", total: "€12.40" })),
  details: [["Sale ID", "SAL-86IEIWBS"], ["Payment method", "Bank transfer"], ["IBAN", "GR1601101250000000012300695"], ["Beneficiary", "Kleaf Workshop"], ["BIC", "ETHNGRAA"], ["Payment reference", "RF18INV00001"]],
  totals: [["Net subtotal", "€10.00"], ["Discount", "€1.00"], ["VAT total", "€2.40"]], total: ["Amount due", "€12.40"], words: ["Invoice Total (in words)", "Twelve euros and forty cents"],
  fileName: "Invoice.pdf", to: "", subject: "", body: "",
});
const bytes = async (document: SheetDocument) => new Uint8Array(await (await renderDocumentPdf(document)).arrayBuffer());
const pages = async (document: SheetDocument) => (Buffer.from(await bytes(document)).toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;

describe("a printed document", () => {
  it("of a few lines is one page, and of many goes on to the next", async () => {
    expect(await pages(invoice(1))).toBe(1);
    expect(await pages(invoice(4))).toBe(1);
    expect(await pages(invoice(30))).toBeGreaterThan(1);
  }, 60_000);

  it("keeps a line whole on one page, and only one taller than a page goes on to the next", async () => {
    const noted = (lines: number) => ({ ...invoice(5), lines: invoice(5).lines.map((line) => ({ ...line, notes: ["note\n".repeat(lines)] })) });
    // Over half a page each: none fits under the parties, nor two on one page.
    expect(await pages(noted(45))).toBe(6);
    const text = readPdf(await bytes(noted(200))).text;
    expect(text.match(/note/g)).toHaveLength(1000);
    expect(await pages(noted(200))).toBeGreaterThan(10);
  }, 60_000);

  it("prints the minus of a discount and of an amount as Sweden writes it", async () => {
    const pdf = readPdf(await bytes({ ...invoice(1), totals: [["Discount", "−€1.00"], ["Balance", formatDocumentMoney(-50, "SEK", "sv-SE")]] }));
    // An en dash: Noto Sans has no minus sign.
    expect(pdf.text).toContain("–€1.00");
    expect(pdf.text).toContain("–50,00");
    expect(pdf.fonts.filter((font) => !/^[A-Z]{6}\+NotoSans-(Regular|Bold)$/.test(font))).toEqual([]);
  }, 60_000);
});
