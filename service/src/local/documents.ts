// Service-side document builders shared by the invoices handlers and the
// accountant export: customer snapshots, taxed document lines, document totals
// and the settings-aware document language resolver.
import type { DocumentLine } from "../../../src/shared/business-documents";
import { documentLanguage as resolveDocumentLanguage, documentWording, lineName } from "../../../src/shared/document-wording";
import type { Language } from "../../../src/shared/i18n-core";
import { customerDisplayName, isBusinessCustomer } from "../../../src/shared/customer-name";
import { roundMoney } from "../../../src/shared/rounding";
import { lineTaxesRate, type LineTax } from "../../../src/shared/tax-engine";
import { DEFAULT_UNIT } from "../../../src/shared/units";
import { readSettings } from "./business-settings";
import type { LocalDb as Db } from "./database";
import type { Customer, CustomerSale, CustomerSaleItem } from "./schema";

export type LineSnapshot = DocumentLine;

/** The taxes a source line stored: the tax engine's (see src/shared/tax-engine.ts). */
export type StoredTaxes = { taxGroupId: string | null; netAmount: number; taxAmount: number; lineTotal: number; taxes: unknown };

/** A document line carrying the taxes its source line was saved with. */
export function taxedLine(
  line: Omit<LineSnapshot, "vatRate" | "netAmount" | "vatAmount" | "grossAmount" | "taxGroupId" | "taxes">,
  stored: StoredTaxes,
): LineSnapshot {
  const taxes = (stored.taxes as LineTax[] | null) ?? [];
  return {
    ...line,
    vatRate: lineTaxesRate(taxes),
    taxGroupId: stored.taxGroupId,
    taxes,
    netAmount: stored.netAmount,
    vatAmount: stored.taxAmount,
    grossAmount: stored.lineTotal,
  };
}

/** An amount in its currency's minor unit; a missing or broken one counts as nothing. */
export const moneyOrZero = (v: number, currency?: string | null) => (Number.isFinite(v) ? roundMoney(v, currency) : 0);

/** The customer fields a document copies. */
export type CustomerDetails = Pick<
  Customer,
  "publicId" | "customerType" | "companyName" | "fullName" | "taxId" | "taxOffice" | "address" | "city" | "postalCode" | "region" | "country" | "countryCode" | "email" | "phone"
>;

/** `walkInName`: what the document calls a sale with no customer, in its language. */
export function buildCustomerSnapshot(customer: CustomerDetails | null, walkInName: string) {
  if (!customer) return { name: walkInName, customerType: "individual", walkIn: true as const };
  const business = isBusinessCustomer(customer);
  const customerType = business ? "business" : "individual";
  return {
    name: customerDisplayName(customer),
    contactName: business ? customer.fullName || undefined : undefined,
    customerType,
    taxId: customer.taxId || undefined,
    taxOffice: customer.taxOffice || undefined,
    address: customer.address || undefined,
    city: customer.city || undefined,
    postalCode: customer.postalCode || undefined,
    region: customer.region || undefined,
    country: customer.country || customer.countryCode || undefined,
    email: customer.email || undefined,
    phone: customer.phone || undefined,
  };
}

/** A document's language: one of the document languages when asked for, otherwise the business country's own. */
export const businessDocumentLanguage = async (db: Db, value: unknown): Promise<Language> =>
  resolveDocumentLanguage(value, (await readSettings(db)).documentLanguage);

/**
 * A document's totals: the sums of its lines. `extraDiscountAmount` is a
 * discount on the whole source (a repair order's own) that its lines already
 * carry, spread over them before tax (spreadDiscount): it only adds to the
 * discount shown.
 */
export function calculateTotals(
  lines: LineSnapshot[],
  a: { totalOverride?: number; extraDiscountAmount?: number; currency?: string | null } = {},
) {
  const { currency } = a;
  const lineNet = moneyOrZero(lines.reduce((s, l) => s + l.netAmount, 0), currency);
  const lineVat = moneyOrZero(lines.reduce((s, l) => s + l.vatAmount, 0), currency);
  const lineGross = moneyOrZero(lines.reduce((s, l) => s + l.grossAmount, 0), currency);
  const lineDiscount = moneyOrZero(lines.reduce((s, l) => s + l.discountAmount, 0), currency);
  const extraDiscount = moneyOrZero(a.extraDiscountAmount ?? 0, currency);
  const grossTotal = moneyOrZero(typeof a.totalOverride === "number" ? a.totalOverride : lineGross, currency);
  return {
    netAmount: lineNet,
    vatAmount: lineVat,
    discountAmount: moneyOrZero(lineDiscount + extraDiscount, currency),
    grossAmount: grossTotal,
    payableAmount: grossTotal,
  };
}

/** A customer sale's lines as a document shows them (also the accountant export's row for a sale with no document). */
export function saleDocumentLines(
  sale: Pick<CustomerSale, "sourceType" | "currency">,
  items: CustomerSaleItem[],
  language: Language,
  currency = sale.currency,
): LineSnapshot[] {
  return items.map((item) =>
    taxedLine(
      {
        id: item.publicId,
        description: lineName([item.name, item.notes], documentWording(language), sale.sourceType),
        quantity: Number(item.quantity),
        unit: item.unitLabel ?? DEFAULT_UNIT,
        unitPrice: moneyOrZero(item.unitPrice ?? 0, currency),
        discountAmount: moneyOrZero(item.discountAmount ?? 0, currency),
        notes: item.notes ?? undefined,
      },
      item,
    ),
  );
}
