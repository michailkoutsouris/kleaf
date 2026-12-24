// The business file the business document suites start from.
import type { CountrySetup } from "../../src/local/business-settings";
import { freshBusinessFile, inspect, mutate } from "./helpers";

/**
 * One VAT 24% group, the business default, added on top of tax-excluded
 * catalog prices (`settings.updateCountrySettings`): the settings the document
 * suites' totals are written for.
 */
export const VAT_24_ON_TOP = {
  pricesIncludeTax: false,
  taxCodes: [{ id: "vat-24", label: { en: "VAT 24%" }, rate: 24, kind: "standard", note: {}, applyOnTop: false }],
  taxGroups: [{ id: "vat-24", label: { en: "VAT 24%" }, codes: ["vat-24"] }],
  defaultTaxGroup: "vat-24",
};

export const PROFILE = { companyName: "Κήπος ΑΕ", taxId: "094014201", address: "Ερμού 1", city: "Αθήνα", postalCode: "10563" };

/**
 * A business file of `setup`'s country (Greece unless given) with its business
 * profile (none with `profile: false`), a business customer Acme, an
 * individual Jane and a Consulting service at 100.
 */
export async function documentsFile({ profile = true, setup = { country: "GR" } as CountrySetup } = {}) {
  const file = await freshBusinessFile({}, setup);
  const { service } = file;
  if (profile) await mutate(service, "businessProfile.saveBusinessProfile", PROFILE);
  await mutate(service, "locations.upsertLocation", { name: "HQ", type: "warehouse" });
  const business = await mutate(service, "customers.upsertCustomer", { customerType: "business", fullName: "Acme", companyName: "Acme", country: "GRC" });
  const individual = await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Jane Roe", country: "GRC" });
  const consulting = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Consulting",
    defaultPrice: 100,
    itemType: "service",
    manualTemplate: { templateName: "Consulting" },
  });
  let sales = 0;
  /** A sale of one hour of consulting, dated `date`. */
  const sale = async (customer: { publicId: string }, date = "2026-03-01") => {
    const id = `SAL-SER${String(++sales).padStart(5, "0")}`;
    await mutate(service, "customerSales.upsertCustomerSale", {
      id,
      customerId: customer.publicId,
      date,
      paymentMethod: "cash",
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }],
    });
    return { id };
  };
  return { ...file, business, individual, consulting, sale };
}

/**
 * A second document of the sale `publicId` is for, made from the sale itself, as a file from 1.0.4 may hold: with
 * `documentNumber`, or a draft. Nothing in the app makes one any more.
 */
export async function seedSecondDocument(path: string, publicId: string, documentNumber: string | null = null) {
  const id = "INV-SECOND01";
  const db = await inspect(path, { writable: true });
  const own: Record<string, string> = {
    id: `'${id}'`, public_id: `'${id}'`, source_type: "'customer_sale'", source_id: "source_sale_id",
    series: "NULL", sequence_number: "NULL", document_number: "?", drafted_from: "NULL",
  };
  const columns = db.all("PRAGMA table_info(invoices)").map(({ name }) => name as string);
  db.run(`INSERT INTO invoices (${columns}) SELECT ${columns.map((name) => own[name] ?? name)} FROM invoices WHERE public_id = ?`, documentNumber, publicId);
  return { id };
}
