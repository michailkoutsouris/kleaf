import { describe, expect, it } from "vitest";

import { amountInWords, documentUnit } from "./document-wording";
import { numberWords } from "./number-words";

describe("a number in words", () => {
  it.each([
    ["en", 1240, "one thousand two hundred forty"],
    ["el", 120, "εκατόν είκοσι"],
    ["el", 3000, "τρεις χιλιάδες"],
    ["el", 221_001, "διακόσιες είκοσι μία χιλιάδες ένα"],
    ["de", 21, "einundzwanzig"],
    ["de", 1101, "eintausendeinhunderteins"],
    ["fr", 71, "soixante et onze"],
    ["fr", 80, "quatre-vingts"],
    ["fr", 80_200, "quatre-vingt mille deux cents"],
    ["fr", 91, "quatre-vingt-onze"],
    ["es", 21_101, "veintiún mil ciento un"],
    ["es", 100, "cien"],
    ["es", 35, "treinta y cinco"],
    ["it", 28, "ventotto"],
    ["it", 1103, "millecentotré"],
    ["it", 21_000, "ventunomila"],
    ["it", 23_000, "ventitremila"],
  ] as const)("%s %i is %s", (language, value, words) => {
    expect(numberWords(value, language)).toBe(words);
  });

  it("prints a million and up as digits", () => {
    expect(numberWords(1_000_000, "en")).toBe("1000000");
  });
});

describe("an amount in words", () => {
  it("names the currency and its minor unit in the document's language", () => {
    expect(amountInWords(12.5, "EUR", "el")).toBe("δώδεκα ευρώ και πενήντα λεπτά");
    expect(amountInWords(2.05, "GBP", "en")).toBe("two British pounds and five pence");
    expect(amountInWords(30, "EUR", "de")).toBe("dreißig Euro");
  });

  it("has no minor part for a currency without decimals", () => {
    expect(amountInWords(1200.4, "JPY", "en")).toBe("one thousand two hundred Japanese yen");
  });
});

describe("a line's unit on a document", () => {
  it("is worded in the document's language and number; a symbol or a typed unit prints as it is", () => {
    expect(documentUnit("day", 3, "el")).toBe("ημέρες");
    expect(documentUnit("hour", 1, "en")).toBe("hour");
    expect(documentUnit("τεμ.", 2, "de")).toBe("Stück");
    expect(documentUnit("kg", 2.5, "fr")).toBe("kg");
    expect(documentUnit("crate", 4, "it")).toBe("crate");
  });
});
