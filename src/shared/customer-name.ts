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

export function customerDisplayName({ customerType, fullName, companyName }: CustomerNameFields): string {
  const person = fullName?.trim() || "";
  const company = companyName?.trim() || "";
  return customerType === "business" ? company || person : person || company;
}

/** The name the label leaves out, or "" when there is none or it says the same. */
export function customerOtherName(fields: CustomerNameFields): string {
  const other = (fields.customerType === "business" ? fields.fullName : fields.companyName)?.trim() || "";
  return other === customerDisplayName(fields) ? "" : other;
}
