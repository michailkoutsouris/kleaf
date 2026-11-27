// The business file the business document suites start from.
import type { LocalService } from "../../src/local/service";
import type { CountrySetup } from "../../src/routes/settings";
import { freshBusinessFile } from "./helpers";

export const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

export const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

/**
 * The country settings the web-era fixtures assumed: one VAT 24% group, the
 * business default, added on top of tax-excluded catalog prices. Their totals
 * keep their numbers through the tax engine (`settings.updateCountrySettings`).
 */
export const VAT_24_ON_TOP = {
  pricesIncludeTax: false,
  taxCodes: [{ id: "vat-24", label: { en: "VAT 24%" }, rate: 24, kind: "standard", note: {}, applyOnTop: false }],
  taxGroups: [{ id: "vat-24", label: { en: "VAT 24%" }, codes: ["vat-24"] }],
  defaultTaxGroup: "vat-24",
};

export const PROFILE = { companyName: "Κήπος ΑΕ", taxId: "094014201", street: "Ερμού", streetNumber: "1", city: "Αθήνα", postalCode: "10563" };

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
      syncId: id,
      customerId: customer.publicId,
      date,
      paymentMethod: "cash",
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }],
    });
    return { id };
  };
  return { ...file, business, individual, consulting, sale };
}
