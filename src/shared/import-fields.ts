// The fields each import kind maps to a file's columns: the wizard lists them
// (labels are translation keys) and the service's mapping schema is built from
// them, a required field taking a column, the rest optional.
import { FIELD_LABELS } from "./field-labels";

export type ImportField = {
  readonly field: string;
  readonly label: string;
  readonly required?: boolean;
  /** Other column headers files commonly give the field (English), which the wizard also matches it by. */
  readonly aliases?: readonly string[];
};

export const CUSTOMER_IMPORT_FIELDS = [
  { field: "fullName", label: "Full Name", required: true },
  { field: "companyName", label: "Company Name" },
  { field: "taxId", label: "Tax ID" },
  { field: "taxOffice", label: "Tax Office" },
  { field: "email", label: "Email" },
  { field: "phone", label: "Phone" },
  { field: "address", label: "Address" },
  { field: "city", label: "City" },
  { field: "postalCode", label: "Postal code" },
  { field: "region", label: "Region" },
  { field: "country", label: "Country", required: true },
  { field: "notes", label: "Notes" },
] as const satisfies readonly ImportField[];

export const SUPPLIER_IMPORT_FIELDS = [
  { field: "name", label: "Name", required: true },
  { field: "legalName", label: "Legal Name" },
  { field: "taxId", label: "Tax ID" },
  { field: "taxOffice", label: "Tax Office" },
  { field: "email", label: "Email" },
  { field: "phone", label: "Phone" },
  { field: "mobile", label: "Mobile" },
  { field: "website", label: "Website" },
  { field: "address", label: "Address" },
  { field: "city", label: "City" },
  { field: "postalCode", label: "Postal code" },
  { field: "region", label: "Region" },
  { field: "country", label: "Country" },
  { field: "notes", label: "Notes" },
] as const satisfies readonly ImportField[];

export const CATALOG_IMPORT_FIELDS = [
  { field: "name", label: "Name", required: true },
  { field: "itemType", label: "Item type" },
  { field: "categoryCode", label: "Classification code" },
  { field: "defaultPrice", label: FIELD_LABELS.sellingPrice, aliases: ["Price"] },
  { field: "vatRate", label: "VAT rate" },
  { field: "unit", label: "Unit" },
  { field: "location", label: "Location" },
  { field: "notes", label: "Notes" },
] as const satisfies readonly ImportField[];

export const OPENING_STOCK_IMPORT_FIELDS = [
  { field: "sku", label: "SKU", required: true },
  { field: "name", label: "Name" },
  { field: "quantity", label: "Quantity", required: true },
  { field: "costPrice", label: FIELD_LABELS.unitCost, aliases: ["Cost price", "Cost"] },
  { field: "unit", label: "Unit" },
  { field: "location", label: "Location" },
] as const satisfies readonly ImportField[];
