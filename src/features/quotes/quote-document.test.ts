import { afterEach, describe, expect, it } from "vitest";

import presetFile from "../../../data/country-presets.json";
import { setFormatOverride } from "@/lib/formats";
import { setLanguage } from "@/lib/i18n";
import { quoteDocument } from "./quote-document";
import type { QuoteRecord } from "./quotes-storage";
import { buildIssuerSnapshot } from "@/shared/business-documents";

// The test setup resets the language; the format override is this file's own.
afterEach(() => setFormatOverride(null));

/** The document titles a Greek-preset business file keeps. */
const TITLES = presetFile.presets.GR.documentTitles;

/** The GB preset's VAT 20% code as a line saved it. */
const VAT_20 = (amount: number) => ({ code: "vat-20", label: { en: "VAT 20%" }, rate: 20, kind: "standard" as const, note: { en: "" }, applyOnTop: false, amount });

const QUOTE: QuoteRecord = {
  id: "QUO-AAAA1111",
  version: 1,
  documentNumber: "QUO-00007",
  customerId: "CUS-AAAA1111",
  customerName: "Acme Ltd",
  customerEmail: "buy@acme.example",
  status: "sent",
  language: "en",
  issueDate: "2026-11-25",
  validUntil: "2026-12-24",
  currency: "GBP",
  subtotal: 240,
  vatAmount: 48,
  discountAmount: 10,
  total: 288,
  itemNames: [],
  acceptedSaleId: undefined,
  notice: null,
  issuerSnapshot: null,
  notes: "Delivery within a week.",
  items: [
    { id: "QUI-AAAA1111", catalogItemId: undefined, notes: undefined, name: "Consulting", quantity: 2, unitPrice: 100, discountAmount: 0, lineTotal: 240, taxGroupId: "vat-20", netAmount: 200, taxAmount: 40, taxes: [VAT_20(40)] },
    { id: "QUI-AAAA2222", catalogItemId: undefined, name: "Setup", quantity: 1, unitPrice: 50, discountAmount: 10, lineTotal: 48, taxGroupId: "vat-20", netAmount: 40, taxAmount: 8, taxes: [VAT_20(8)], notes: "On site" },
  ],
};

const PROFILE = {
  companyName: "Kleaf Workshop",
  taxId: "GB123456789",
  taxOffice: "",
  businessProfession: "Repairs",
  street: "High Street",
  streetNumber: "1",
  postalCode: "SW1A 1AA",
  city: "London",
  region: "",
};

describe("a quote as a document for the customer", () => {
  it("carries the business profile, the customer, the lines, the totals and the validity, in the business's formats", () => {
    setFormatOverride("en-GB");
    const document = quoteDocument(QUOTE, PROFILE, TITLES, "en-GB");

    expect(document).toMatchObject({
      title: "Quote / Pro-forma invoice QUO-00007",
      fileName: "Quote Pro-forma invoice QUO-00007.pdf",
      parties: [
        {
          title: "Issuer",
          name: "Kleaf Workshop",
          lines: ["High Street 1, SW1A 1AA London"],
          details: [
            ["Profession", "Repairs"],
            ["VAT / Tax ID", "GB123456789"],
          ],
        },
        { title: "Customer", name: "Acme Ltd", lines: ["buy@acme.example"], details: [] },
      ],
      facts: [
        ["Issue date", "25/11/2026"],
        ["Valid until", "24/12/2026"],
      ],
      lines: [
        { name: "Consulting", notes: ["VAT 20%"], quantity: "2", unitPrice: "£100.00", total: "£240.00" },
        { name: "Setup", notes: ["On site · Discount −£10.00 · VAT 20%"], quantity: "1", unitPrice: "£50.00", total: "£48.00" },
      ],
      totals: [
        ["Net subtotal", "£240.00"],
        ["Discount", "−£10.00"],
        ["VAT total", "£48.00"],
      ],
      total: ["Amount due", "£288.00"],
      notes: "Delivery within a week.",
      to: "buy@acme.example",
      subject: "Quote / Pro-forma invoice QUO-00007 · Kleaf Workshop",
    });
    expect(document.body).toBe(
      [
        "Hello Acme Ltd,",
        "",
        "Please find attached our quote QUO-00007 for £288.00, valid until 24/12/2026.",
        "",
        "Kleaf Workshop",
      ].join("\n"),
    );
  });

  it("prints a sent quote's frozen issuer, not the profile as it is now; a draft prints the live profile", () => {
    const frozen = buildIssuerSnapshot(
      { companyName: "Old Name Ltd", taxId: "GB000000001", businessProfession: "Repairs", street: "Low Road", streetNumber: "9", postalCode: "E1 6AN", city: "London" },
      "GB",
    );
    const sent = quoteDocument({ ...QUOTE, issuerSnapshot: frozen }, PROFILE, TITLES, "en-GB");
    expect(sent.parties[0]).toMatchObject({
      name: "Old Name Ltd",
      lines: ["Low Road 9, E1 6AN London"],
      details: [
        ["Profession", "Repairs"],
        ["VAT / Tax ID", "GB000000001"],
      ],
    });

    const draft = quoteDocument({ ...QUOTE, status: "draft", issuerSnapshot: null }, PROFILE, TITLES, "en-GB");
    expect(draft.parties[0]).toMatchObject({ name: "Kleaf Workshop", lines: ["High Street 1, SW1A 1AA London"] });
  });

  it("leaves out what the quote and the business profile don't have", () => {
    setFormatOverride("en-GB");
    const document = quoteDocument(
      { ...QUOTE, customerName: undefined, customerEmail: undefined, validUntil: undefined, discountAmount: 0, notes: undefined },
      { companyName: "", taxId: "" },
      TITLES, "en-GB"
    );

    expect(document.parties.map(({ name, lines, details }) => ({ name, lines, details }))).toEqual([
      { name: "—", lines: [], details: [] },
      { name: "—", lines: [], details: [] },
    ]);
    expect(document.facts).toEqual([["Issue date", "25/11/2026"]]);
    expect(document.totals.map(([label]) => label)).toEqual(["Net subtotal", "VAT total"]);
    expect(document.to).toBe("");
    expect(document.subject).toBe("Quote / Pro-forma invoice QUO-00007");
    expect(document.body).toBe("Please find attached our quote QUO-00007 for £288.00.");
  });

  it("takes its title from the business file's document titles in the document's language", () => {
    expect(quoteDocument({ ...QUOTE, language: "el" }, PROFILE, TITLES, "en-GB").title).toBe("Προσφορά / Προτιμολόγιο QUO-00007");
    // A language the titles lack falls back to English; a quote from before numbering shows its id.
    expect(quoteDocument({ ...QUOTE, language: "de", documentNumber: undefined }, PROFILE, TITLES, "en-GB").title).toBe(
      "Quote / Pro-forma invoice QUO-AAAA1111",
    );
  });

  it("is written in the interface language when the quote has none", () => {
    setLanguage("de");
    // The service always sends one now; the fallback stays for a quote read from elsewhere.
    expect(quoteDocument({ ...QUOTE, language: undefined } as unknown as QuoteRecord, PROFILE, TITLES, "en-GB").total?.[0]).toBe("Zu zahlen");
  });

  it("is written in the quote's own language, whatever the interface's (SPE-9); dates and figures follow the business", () => {
    setFormatOverride("en-GB");
    const document = quoteDocument({ ...QUOTE, language: "de" }, PROFILE, TITLES, "en-GB");

    expect(document.facts).toEqual([
      ["Ausstellungsdatum", "25/11/2026"],
      ["Gültig bis", "24/12/2026"],
    ]);
    expect(document.total?.[1]).toBe("£288.00");
    expect(document.columns).toMatchObject({ item: "Position", unitPrice: "Einzelpreis" });
    expect(document.total?.[0]).toBe("Zu zahlen");
    expect(document.body.split("\n")[0]).toBe("Guten Tag Acme Ltd,");
    expect(document.body).toContain("Anbei erhalten Sie unser Angebot QUO-00007");
  });

  it("prints each line's tax label and rate, and the note of an exempt or reverse-charge code", () => {
    const reverseCharge = {
      code: "reverse-charge",
      label: { en: "Reverse charge" },
      rate: 0,
      kind: "reverse-charge" as const,
      note: { en: "Reverse charge: customer to account for the VAT to HMRC" },
      applyOnTop: false,
      amount: 0,
    };
    const document = quoteDocument(
      {
        ...QUOTE,
        items: [
          { ...QUOTE.items![0], taxGroupId: "vat-5", taxes: [{ ...VAT_20(10), code: "vat-5", label: { en: "Reduced VAT" }, rate: 5 }] },
          { ...QUOTE.items![1], taxGroupId: "reverse-charge", taxAmount: 0, lineTotal: 40, taxes: [reverseCharge] },
        ],
      },
      PROFILE,
      TITLES, "en-GB"
    );

    expect(document.lines.map((line) => line.notes)).toEqual([
      ["Reduced VAT 5%"],
      ["On site · Discount −£10.00 · Reverse charge 0% · Reverse charge: customer to account for the VAT to HMRC"],
    ]);
  });
});
