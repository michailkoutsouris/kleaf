import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { setLanguage } from "./i18n";
import { en } from "./translations/en";

import { validationIssues } from "@/lib/validation";
import { customerSchema } from "@/features/customers/form-schemas";
import { inventorySupplierProfileSchema } from "@/features/suppliers/form-schemas";

describe("validation messages", () => {
  // Every message a form can show is a translation key, so all six languages carry it;
  // forms (each feature's form-schemas.ts) pick their fields from the argument schemas, so those messages count too.
  // What `.describe` says is for agents, which read English.
  it("are all keys of the translation files", () => {
    const schemas = readdirSync("src/shared/rpc-schemas").map((file) => `src/shared/rpc-schemas/${file}`);
    const forms = readdirSync("src/features").map((feature) => `src/features/${feature}/form-schemas.ts`).filter((file) => existsSync(file));
    const source = ["src/lib/validation.ts", "src/shared/country-presets.ts", ...schemas, ...forms].map((file) => readFileSync(file, "utf8")).join("\n")
      .replace(/\.describe\((?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\)/g, "");
    const messages = [...source.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
      .map(([, text]) => JSON.parse(`"${text}"`) as string)
      .filter((text) => /^[A-Z].* /.test(text));

    expect([...new Set(messages)].filter((message) => !(message in en))).toEqual([]);
  });

  it("show in the interface language", () => {
    setLanguage("de");
    const issues = validationIssues(customerSchema, {
      customerType: "individual",
      fullName: "Anna Konstantinou",
      email: "not-an-email",
      country: "GRC",
    });

    expect(issues).toContainEqual({ field: "email", message: "Ungültiges E-Mail-Format" });
  });
});

describe("validationIssues", () => {
  it("returns validation error messages in Greek for a Greek UI and in English otherwise", () => {
    const input = { name: " ", supplierType: "wholesaler", paymentTerms: "net_30", paymentMethod: "bank_transfer", contacts: [] };

    setLanguage("el");
    expect(validationIssues(inventorySupplierProfileSchema, input)).toEqual([
      { field: "name", message: "Το όνομα προμηθευτή είναι υποχρεωτικό" },
    ]);
    setLanguage("en");
    expect(validationIssues(inventorySupplierProfileSchema, input)).toEqual([
      { field: "name", message: "Supplier name is required" },
    ]);
  });

  it("names a too-long text's limit from the schema, in the interface language", () => {
    const input = { name: "x".repeat(101), supplierType: "wholesaler", paymentTerms: "net_30", paymentMethod: "bank_transfer", contacts: [] };
    expect(validationIssues(inventorySupplierProfileSchema, input)).toEqual([{ field: "name", message: "Use at most 100 characters." }]);
    setLanguage("el");
    expect(validationIssues(inventorySupplierProfileSchema, input)).toEqual([{ field: "name", message: "Έως 100 χαρακτήρες." }]);
  });
});
