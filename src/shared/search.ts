import { vehicleHeadline } from "./vehicle-label";

/**
 * The form a text is searched in: letter case and accents folded away, so
 * "φιλτρο" finds "Φίλτρο" and "cafe" finds "Café". Every text search (the
 * service's list filters, record search, the tables, the pickers) compares
 * the searchKey of the query with the searchKey of the field.
 */
export const searchKey = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

type Text = string | null | undefined;

/**
 * The fields a record of each kind is found by, declared once: the list
 * table's search (meta.search), the service's list filter (q), the command
 * palette's record search (pageData.searchRecords) and the agent's list tools
 * all read these, so a record found on one surface is found on every one.
 * A window table may add only words it translates itself (a coded value's
 * label); a phone is also matched however it is spaced (meta.searchPhones).
 */
export const SEARCH_FIELDS = {
  customer: (row: { id: string; fullName?: Text; companyName?: Text; email?: Text; phone?: Text; taxId?: Text }): Text[] =>
    [row.fullName, row.companyName, row.email, row.phone, row.taxId, row.id],
  supplier: (row: { id: string; name?: Text; legalName?: Text; email?: Text; phone?: Text; taxId?: Text }): Text[] =>
    [row.name, row.legalName, row.email, row.phone, row.taxId, row.id],
  inventoryItem: (row: { id: string; name?: Text; sku?: Text; barcode?: Text; description?: Text }): Text[] =>
    [row.name, row.sku, row.barcode, row.description, row.id],
  catalogItem: (row: { id: string; customName?: Text; templateName?: Text; categoryLabel?: Text; categoryCode?: Text; barcode?: Text }): Text[] =>
    [row.customName, row.templateName, row.categoryLabel, row.categoryCode, row.barcode, row.id],
  vehicle: (row: { id: string; make?: Text; model?: Text; year?: number | null; licensePlate?: Text; vin?: Text; color?: Text }): Text[] =>
    [vehicleHeadline(row), row.licensePlate, row.vin, row.color, row.id],
};

/** Whether any of a record's fields holds the query, folded by searchKey; an empty query matches every record. */
export const matchesFields = (fields: Text[], query: string): boolean => {
  const key = searchKey(query);
  return !key || fields.some((field) => searchKey(field ?? "").includes(key));
};
