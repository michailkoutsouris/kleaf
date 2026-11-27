// The quote PDF itself, rendered by @react-pdf/renderer and read back: what it
// draws, and with which fonts. Names in Latin, Greek and Cyrillic all print
// in the embedded Noto Sans, none as a missing-glyph box or in a fallback font.
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import presetFile from "../../../data/country-presets.json";
import { setFormatOverride } from "@/lib/formats";
import { quoteDocument } from "@/lib/quote-document";
import { readPdf } from "@/test/pdf-text";

// The app loads its fonts from /fonts/ in the window; here they come from public/fonts/.
vi.mock("@react-pdf/renderer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@react-pdf/renderer")>();
  const Font = Object.create(actual.Font);
  Font.register = (options: { family: string; fonts: Array<{ src: string }> }) =>
    actual.Font.register({ ...options, fonts: options.fonts.map((font) => ({ ...font, src: join(process.cwd(), "public", font.src) })) });
  return { ...actual, Font };
});

afterEach(() => setFormatOverride(null));

/** The GB preset's VAT 20% code as each line saved it. */
const VAT_20 = { code: "vat-20", label: { en: "VAT 20%" }, rate: 20, kind: "standard" as const, note: { en: "" }, applyOnTop: false, amount: 20 };

describe("the quote PDF", () => {
  it("shows the business profile, the customer, the lines, the totals and the validity, every name in its own script", async () => {
    setFormatOverride("en-GB");
    const { renderQuotePdf } = await import("@/components/quotes/QuotePdf");
    const document = quoteDocument(
      {
        id: "QUO-AAAA1111",
        documentNumber: "QUO-00001",
        customerPublicId: "CUS-AAAA1111",
        customerName: "Иван Петров",
        customerEmail: "ivan@example.test",
        status: "sent",
        language: "en",
        issueDate: "2026-11-25",
        validUntil: "2026-12-24",
        currency: "GBP",
        subtotal: 300,
        vatAmount: 60,
        discountAmount: 0,
        total: 360,
        items: [
          { name: "Garden design", quantity: 1, unitPrice: 100, discountAmount: 0, lineTotal: 120, taxGroupId: "vat-20", netAmount: 100, taxAmount: 20, taxes: [VAT_20] },
          { name: "Κηπουρική εργασία", quantity: 1, unitPrice: 100, discountAmount: 0, lineTotal: 120, taxGroupId: "vat-20", netAmount: 100, taxAmount: 20, taxes: [VAT_20] },
          { name: "Садовые работы", quantity: 1, unitPrice: 100, discountAmount: 0, lineTotal: 120, taxGroupId: "vat-20", netAmount: 100, taxAmount: 20, taxes: [VAT_20] },
        ],
      },
      { companyName: "Κήπος Παπαδόπουλος", street: "Ermou", streetNumber: "10", postalCode: "10563", city: "Athens", taxId: "EL094014201" },
      presetFile.presets.GR.documentTitles,
    );

    const blob = await renderQuotePdf(document);
    // jsdom's Blob has no arrayBuffer().
    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(blob);
    });
    const pdf = readPdf(new Uint8Array(bytes));
    const text = pdf.text.replace(/\s+/g, " ");

    for (const drawn of [
      "Quote / Pro-forma invoice QUO-00001",
      "Κήπος Παπαδόπουλος",
      "Ermou 10, 10563 Athens",
      "VAT / Tax ID EL094014201",
      "Иван Петров",
      "ivan@example.test",
      "Garden design",
      "Κηπουρική εργασία",
      "Садовые работы",
      "VAT 20%",
      "Net subtotal £300.00",
      "VAT total £60.00",
      "Amount due £360.00",
      "Valid until 24/12/2026",
    ]) {
      expect(text).toContain(drawn);
    }
    expect(text).not.toMatch(/€|\bEUR\b|\beuros?\b/i); // the quote's own currency, never a default one
    expect(pdf.missingGlyphs).toBe(0);
    expect(pdf.fonts.length).toBeGreaterThan(0);
    expect(pdf.fonts.filter((font) => !/^[A-Z]{6}\+NotoSans-(Regular|Bold)$/.test(font))).toEqual([]);
  });
});
