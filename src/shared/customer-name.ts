/**
 * How a customer is named wherever one is shown, in the window and in the
 * service alike: a business leads with its company name, a private customer
 * with their full name. The other name (the person behind a business, a
 * private customer's company) is what a picker row or a table cell adds.
 */
export interface CustomerNameFields {
  customerType?: string | null;
  fullName?: string | null;
  companyName?: string | null;
}

/**
 * A business customer is one whose type says so: its lists, pickers and
 * documents lead with the company, and its sales are invoiced. A private
 * customer stays private though a company name is kept on the record.
 */
export const isBusinessCustomer = (fields: Pick<CustomerNameFields, "customerType"> | null | undefined) => fields?.customerType === "business";

export function customerDisplayName(fields: CustomerNameFields): string {
  const person = fields.fullName?.trim() || "";
  const company = fields.companyName?.trim() || "";
  return isBusinessCustomer(fields) ? company || person : person || company;
}

/** The name the label leaves out, or "" when there is none or it says the same. */
export function customerOtherName(fields: CustomerNameFields): string {
  const other = (isBusinessCustomer(fields) ? fields.fullName : fields.companyName)?.trim() || "";
  return other === customerDisplayName(fields) ? "" : other;
}
