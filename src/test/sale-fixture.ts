import type { CustomerSaleRecord } from "@/features/sales/sales-storage";

type SaleLine = CustomerSaleRecord["items"][number];

/** A sale as customerSales.listCustomerSales returns it, with the fields a test names. */
export const saleFixture = ({
  items = [],
  ...fields
}: Partial<Omit<CustomerSaleRecord, "items">> & { items?: Partial<SaleLine>[] }): CustomerSaleRecord => ({
  id: "SAL-AAAA0000",
  version: 1,
  customerId: null,
  customerName: "",
  customerOtherName: "",
  customerType: null,
  date: "2026-01-01",
  amount: fields.amount ?? 0,
  currency: null,
  // As the service reads a sale with no tax: all net, and paid in full unless it says otherwise.
  netAmount: fields.amount ?? 0,
  taxAmount: 0,
  paymentMethod: "cash",
  paymentStatus: "paid",
  paidAmount: fields.paymentStatus === "unpaid" ? 0 : (fields.amount ?? 0),
  payments: [],
  returnedAmount: 0,
  refundedAmount: 0,
  returns: [],
  notes: undefined,
  sourceType: undefined,
  sourceId: undefined,
  ...fields,
  items: items.map((line) => ({
    id: "SLI-AAAA0000",
    catalogItemId: "",
    templateId: null,
    quantity: 1,
    unitPrice: 0,
    discountAmount: 0,
    lineTotal: 0,
    taxGroupId: null,
    netAmount: 0,
    taxAmount: 0,
    taxes: [],
    notes: null,
    name: null,
    unitLabel: null,
    categoryCode: null,
    categoryLabel: null,
    serials: [],
    lots: [],
    ...line,
  })),
});
