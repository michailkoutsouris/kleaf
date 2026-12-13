import { describe, expect, it } from "vitest";

import { taxIdWarning } from "@/lib/tax-id-warning";
import { documentTitle } from "@/shared/business-documents";
import { checkTaxId, type CountryPreset, findCountryPresetProblems, businessDocumentLanguage, businessFormatLocale } from "@/shared/country-presets";

import presetFile from "../../data/country-presets.json";

// The data checks below prove the file has this shape; JSON imports widen literals to string.
const presets = presetFile.presets as unknown as Record<string, CountryPreset>;

// ISO 3166-1 alpha-2 codes of the 27 EU member states (Greece is GR, not its VAT prefix EL).
const EU_27 = ["AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU", "IE",
  "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"];

describe("country presets", () => {
  it("cover the EU-27 and the UK by ISO country code, plus Other", () => {
    expect(Object.keys(presets).sort()).toEqual([...EU_27, "GB", "OTHER"].sort());
  });

  it("flag Greece as needing certified software or an online channel, with a bilingual notice that stays on", () => {
    const { documentValidity } = presets.GR;
    expect(documentValidity.requiresCertifiedChannel).toBe(true);
    expect(documentValidity.notice).toEqual({
      text: { el: "ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ", en: "NOT A TAX DOCUMENT" },
    });
  });

  it("title an English document in English whatever the business country", () => {
    for (const country of ["FR", "DE", "IT", "PL"]) expect(documentTitle(presets[country].documentTitles, "invoice", "en")).toBe("Invoice");
    expect(documentTitle(presets.FR.documentTitles, "invoice", "fr")).toBe("Facture");
  });

  it("give Other no tax codes and a neutral notice that can be turned off", () => {
    const other = presets.OTHER;
    expect(other.taxCodes).toEqual([]);
    // No known rule (null): its notice is the neutral one the owner may turn off.
    expect(other.documentValidity.requiresCertifiedChannel).toBeNull();
    expect(other.documentValidity.notice).not.toBeNull();
  });
});

describe("a business's document language", () => {
  it("is its country preset's first document language, English without one", () => {
    expect(businessDocumentLanguage("GR")).toBe("el");
    expect(businessDocumentLanguage("DE")).toBe("de");
    expect(businessDocumentLanguage(null)).toBe("en");
  });
});

describe("a business's document format", () => {
  it("is the format chosen in Settings, else its country preset's locale, British English for Other", () => {
    expect(businessFormatLocale("AT")).toBe("de-AT");
    expect(businessFormatLocale("AT", "fr-FR")).toBe("fr-FR");
    expect(businessFormatLocale(null)).toBe("en-GB");
    // A format no preset offers is not one the documents print in.
    expect(businessFormatLocale("AT", "en-US")).toBe("de-AT");
  });
});

describe("country preset data checks", () => {
  it("pass for the shipped file", () => {
    expect(findCountryPresetProblems(presetFile)).toEqual([]);
  });

  // Each case breaks one copy of the Greek preset; the checks must name it.
  const broken: Array<[string, (preset: any) => void]> = [
    ["no source date", (p) => delete p.sourceDate],
    ["no tax-rate source", (p) => (p.taxSources = [])],
    ["a source without a date", (p) => delete p.documentValidity.sources[0].accessed],
    ["no document-validity source", (p) => (p.documentValidity.sources = [])],
    ["a rate above 100%", (p) => (p.taxCodes[0].rate = 100.5)],
    ["a negative rate", (p) => (p.taxCodes[0].rate = -1)],
    ["a rate with 5 decimals", (p) => (p.taxCodes[0].rate = 24.00001)],
    ["an unknown currency", (p) => (p.currency = "EUD")],
    ["a group naming a missing code", (p) => (p.taxGroups = [{ id: "both", label: { el: "Και τα δύο", en: "Both" }, codes: ["vat-24", "vat-99"] }])],
    ["a default group that does not exist", (p) => (p.defaultTaxGroup = "nope")],
    ["a tax-ID format that does not compile", (p) => (p.taxId.format = "^(\\d{9}$")],
    ["an unanchored tax-ID format", (p) => (p.taxId.format = "\\d{9}")],
    ["no document titles", (p) => delete p.documentTitles],
    ["a missing receipt title", (p) => delete p.documentTitles.el.receipt],
    ["titles missing for one of its languages", (p) => delete p.documentTitles.en],
    ["an exempt code without a printed note", (p) => {
      const exempt = p.taxCodes.find((code: any) => code.kind === "exempt");
      exempt.note.el = "";
    }],
    ["a tax code without a kind", (p) => delete p.taxCodes[0].kind],
    ["a tax code without the apply-on-top flag", (p) => delete p.taxCodes[0].applyOnTop],
  ];

  // A document in English (the fallback for any language a preset lacks) must not mix in another language.
  it.each([
    ["a tax label", (p: any) => delete p.taxCodes[0].label.en],
    ["a tax group label", (p: any) => (p.taxGroups = [{ id: "both", label: { fr: "Les deux" }, codes: [p.taxCodes[0].id] }])],
    ["an exemption note", (p: any) => delete p.taxCodes.find((code: any) => code.kind === "exempt").note.en],
    ["the tax-ID label", (p: any) => delete p.taxId.label.en],
    ["the document titles", (p: any) => delete p.documentTitles.en],
    ["a module label", (p: any) => delete p.modules.touristTax.label.en],
  ])("fail for a French preset whose %s has no English", (_, breakIt) => {
    const france = structuredClone(presets.FR);
    breakIt(france);
    expect(findCountryPresetProblems({ presets: { FR: france } })).not.toEqual([]);
  });

  it.each(broken)("fail for a preset with %s", (_, breakIt) => {
    const greece = structuredClone(presets.GR);
    breakIt(greece);
    const problems = findCountryPresetProblems({ presets: { GR: greece } });
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.every((problem) => problem.startsWith("GR"))).toBe(true);
  });
});

describe("Greek tax ID (ΑΦΜ)", () => {
  const afm = presets.GR.taxId!;

  it("accepts fabricated, checksum-valid numbers, with or without the EL prefix", () => {
    expect(checkTaxId(afm, "123456783")).toBe(true);
    expect(checkTaxId(afm, "448756087")).toBe(true);
    expect(checkTaxId(afm, "EL 448 756 087")).toBe(true);
    expect(checkTaxId(afm, "el448756087")).toBe(true);
  });

  it("rejects mistyped numbers", () => {
    expect(checkTaxId(afm, "123456784")).toBe(false); // wrong check digit
    expect(checkTaxId(afm, "123456738")).toBe(false); // swapped digits
    expect(checkTaxId(afm, "12345678")).toBe(false); // digit missing
    expect(checkTaxId(afm, "1234567833")).toBe(false); // digit doubled
    expect(checkTaxId(afm, "12345678O")).toBe(false); // letter O for zero
  });
});

describe("EU and UK VAT-number formats", () => {
  // [fabricated sample that passes its country's own check digit (generated with
  // python-stdnum), ...mistyped variants]. Mistypes are a dropped or extra
  // character, or the letter O typed for a zero-like digit.
  const cases: Record<string, [string, ...string[]]> = {
    AT: ["ATU71707691", "ATU7170769", "ATUO1707691", "AT71707691"],
    BE: ["BE0175376000", "BE017537600", "BEO175376000"],
    BG: ["BG834716523", "BG83471652", "BGO34716523"],
    CY: ["CY24377080H", "CY24377080", "CYO4377080H"],
    CZ: ["CZ39031543", "CZ3903154", "CZO9031543"],
    DE: ["DE322810517", "DE32281051", "DEO22810517"],
    DK: ["DK26 67 16 20", "DK26 67 16 2", "DKO6 67 16 20"],
    EE: ["EE256943694", "EE25694369", "EEO56943694"],
    ES: ["ESB29569399", "ESB2956939", "ESBO9569399"],
    FI: ["FI44737530", "FI4473753", "FIO4737530"],
    FR: ["FR39767860836", "FR3976786083", "FR397678608367"],
    GR: ["EL448756087", "EL44875608", "ELO48756087"],
    HR: ["HR17914787765", "HR1791478776", "HRO7914787765"],
    HU: ["HU68811013", "HU6881101", "HUO8811013"],
    IE: ["IE0444074I", "IE0444074", "IEO444074I"],
    IT: ["IT89080630851", "IT8908063085", "ITO9080630851"],
    LT: ["LT329155717", "LT32915571", "LTO29155717"],
    LU: ["LU12748638", "LU1274863", "LUO2748638"],
    LV: ["LV48692929432", "LV4869292943", "LVO8692929432"],
    MT: ["MT61423593", "MT6142359", "MTO1423593"],
    NL: ["NL014479540B01", "NL014479540B0", "NL014479540B017"],
    PL: ["PL4043618223", "PL404361822", "PLO043618223"],
    PT: ["PT857060090", "PT85706009", "PTO57060090"],
    RO: ["RO36563757", "ROO6563757", "RO365637571234"],
    SE: ["SE543694279001", "SE54369427900", "SEO43694279001"],
    SI: ["SI91074274", "SI9107427", "SIO1074274"],
    SK: ["SK8223473973", "SK822347397", "SKO223473973"],
    GB: ["GB226478448", "GB22647844", "GBO26478448"],
  };

  it("covers every preset with a tax ID", () => {
    const withTaxId = Object.entries(presets).filter(([, preset]) => preset.taxId).map(([key]) => key);
    expect(Object.keys(cases).sort()).toEqual(withTaxId.sort());
  });

  it.each(Object.entries(cases))("%s accepts its sample with and without the prefix, rejects mistypes", (key, [sample, ...mistyped]) => {
    const taxId = presets[key].taxId!;
    expect(checkTaxId(taxId, sample)).toBe(true);
    expect(checkTaxId(taxId, sample.slice(2))).toBe(true);
    for (const typo of mistyped) expect(checkTaxId(taxId, typo), typo).toBe(false);
  });

  // Customers and suppliers keep their country as ISO alpha-3.
  const alpha3: Record<string, string> = {
    AT: "AUT", BE: "BEL", BG: "BGR", CY: "CYP", CZ: "CZE", DE: "DEU", DK: "DNK", EE: "EST", ES: "ESP",
    FI: "FIN", FR: "FRA", GR: "GRC", HR: "HRV", HU: "HUN", IE: "IRL", IT: "ITA", LT: "LTU", LU: "LUX",
    LV: "LVA", MT: "MLT", NL: "NLD", PL: "POL", PT: "PRT", RO: "ROU", SE: "SWE", SI: "SVN", SK: "SVK",
    GB: "GBR",
  };

  it.each(Object.entries(cases))("%s warns a customer or supplier there about mistypes only", (key, [sample, ...mistyped]) => {
    const country = alpha3[key];
    expect(taxIdWarning(country, sample)).toBeNull();
    expect(taxIdWarning(country, sample.slice(2))).toBeNull();
    for (const typo of mistyped) expect(taxIdWarning(country, typo), typo).not.toBeNull();
  });
});
