import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import type { BusinessDocumentKind, DocumentNotice } from "@/shared/business-documents";
import type { LineTax } from "@/shared/tax-engine";
import {
  invalidateRpc,
  removeRpcListRow,
  upsertRpcListRow,
} from "@/lib/query-client";
import { INVENTORY_STOCK_RPC_QUERIES } from "@/lib/storage";
import { LISTING_RPC_QUERIES, RENTAL_RPC_QUERIES } from "@/lib/vehicles-storage";
import type { DocumentLanguage } from "@/shared/document-wording";

export type InvoiceSourceType =
  | "customer_sale"
  | "vehicle_repair_order"
  | "vehicle_sale_listing"
  | "vehicle_rental"
  | "invoice_credit"
  | "customer_sale_delivery";

/** The business document kinds an invoice record holds (quotes are the fifth, kept apart). */
export type InvoiceDocumentKind = Exclude<BusinessDocumentKind, "quote">;

export type DeliveryPurpose =
  | "sale"
  | "return"
  | "storage"
  | "internal_transfer";

export type DeliveryStatus = "issued" | "in_transit" | "delivered";

export type DeliveryDetails = {
  vehiclePlate?: string | null;
  loadingAddress?: string | null;
  unloadingAddress?: string | null;
  purpose?: DeliveryPurpose | null;
  dispatchDate?: string | null;
  dispatchTime?: string | null;
  status?: DeliveryStatus | null;
  deliveredAt?: number | null;
};

type InvoiceTemplate = "vercel_light";
export type InvoiceLanguage = DocumentLanguage;
export type InvoicePaymentMethod = "cash" | "card" | "transfer" | "other";

export type InvoicePartySnapshot = {
  name?: string;
  contactName?: string;
  customerType?: string;
  taxId?: string;
  taxOffice?: string;
  gemiNumber?: string;
  gemiOffice?: string;
  profession?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  region?: string;
  country?: string;
  email?: string;
  phone?: string;
};

type InvoiceLineItem = {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountAmount: number;
  vatRate: number;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  notes?: string;
  /** The tax group and taxes the source line was saved with (none on a document from before the tax engine). */
  taxGroupId?: string | null;
  taxes?: LineTax[];
};

type InvoiceTotals = {
  netAmount: number;
  vatAmount: number;
  discountAmount: number;
  grossAmount: number;
  payableAmount: number;
  currency: string;
};

export type InvoiceLabels = {
  title: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  issuer: string;
  customer: string;
  contactName: string;
  taxId: string;
  taxOffice: string;
  gemi: string;
  profession: string;
  address: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discount: string;
  vatRate: string;
  net: string;
  vat: string;
  gross: string;
  subtotal: string;
  totalVat: string;
  grandTotal: string;
  paymentMethod: string;
  notes: string;
  sourceMetadata: string;
  currency: string;
  paymentMethods: Record<InvoicePaymentMethod, string>;
};

type InvoiceSourceMetadataItem = {
  label: string;
  value: string;
};

export type InvoiceRecord = {
  id: string;
  publicId: string;
  // The number in its document series (e.g. "INV-00042"); publicId is only the
  // technical id. Null on a draft, until it is issued.
  series?: string | null;
  sequenceNumber?: number | null;
  documentNumber?: string | null;
  sourceType: InvoiceSourceType;
  sourcePublicId: string;
  sourceSalePublicId?: string;
  documentKind: InvoiceDocumentKind;
  // The kind's tax-authority document-type code (e.g. "11.4" for a retail
  // credit note). Never printed on the document.
  mydataDocType?: string | null;
  // Credit notes: publicId of the credited document.
  relatedInvoicePublicId?: string | null;
  // Delivery notes: transport data + issued/in_transit/delivered lifecycle.
  deliveryDetails?: DeliveryDetails | null;
  template: InvoiceTemplate;
  language: InvoiceLanguage;
  issueDate: string;
  dueDate?: string;
  currency: string;
  paymentMethod?: InvoicePaymentMethod;
  issuerSnapshot: InvoicePartySnapshot;
  customerSnapshot: InvoicePartySnapshot;
  lineItems: InvoiceLineItem[];
  totals: InvoiceTotals;
  labels: InvoiceLabels;
  sourceMetadata?: InvoiceSourceMetadataItem[];
  notes?: string;
  createdByUserId?: string;
  createdAt: number;
  updatedAt?: number;
  version?: number;
  // The validity notice it was issued with: non-fiscal with the preset's
  // notice, Other's neutral notice, or none.
  notice?: DocumentNotice;
  // Set when a create-reversal cancels the document; the legal numbered row
  // is never deleted, only voided.
  cancelledAt?: number | null;
  cancelledByUserId?: string | null;
};

type InvoiceDraftOptions = {
  /** Saved unnumbered, for issueInvoice to issue later. */
  draft?: boolean;
  language?: InvoiceLanguage;
  issueDate?: string;
  dueDate?: string;
  notes?: string;
};

function stripUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T;
}

const INVOICE_RPC_QUERIES = [
  "invoices.listInvoices",
  // A sale's documents are issued from the Sales page: its views refresh too.
  "customerSales.listCustomerSales",
  "pageData.getReportsPageData",
  "receivables.getAging",
  // Invoice creators are triggered from repair orders / vehicle sales /
  // rentals, so refresh the vehicles cluster too.
  "pageData.getVehiclesPageData",
] as const;

export async function createCustomerSaleInvoice(
  id: string,
  options: InvoiceDraftOptions & { kind?: "invoice" | "receipt" },
) {
  const saved = await rpcMutation<InvoiceRecord>(
    rpcApi.invoices.createCustomerSaleInvoice,
    stripUndefined({
      id,
      ...options,
      clientMutationId: createClientMutationId(),
    }),
  );
  // Write-through: the creator returns the invoice row (same shape as the
  // listInvoices rows), so prime it into the list cache immediately.
  upsertRpcListRow("invoices.listInvoices", saved);
  invalidateRpc(INVOICE_RPC_QUERIES);
  return saved;
}

export async function createRepairOrderInvoice(
  id: string,
  options: InvoiceDraftOptions & { paymentMethod?: InvoicePaymentMethod },
) {
  const saved = await rpcMutation<InvoiceRecord>(
    rpcApi.invoices.createRepairOrderInvoice,
    stripUndefined({
      id,
      paymentMethod: options.paymentMethod,
      language: options.language,
      issueDate: options.issueDate,
      dueDate: options.dueDate,
      notes: options.notes,
      clientMutationId: createClientMutationId(),
    }),
  );
  upsertRpcListRow("invoices.listInvoices", saved);
  // An order invoiced before it was completed takes its parts out of stock now.
  invalidateRpc([...INVOICE_RPC_QUERIES, ...INVENTORY_STOCK_RPC_QUERIES]);
  return saved;
}

export async function createVehicleSaleInvoice(
  id: string,
  options: InvoiceDraftOptions & {
    soldToCustomerId?: string;
    soldPrice?: number;
    soldAt?: string;
    paymentMethod?: InvoicePaymentMethod;
    /** The listing's tax group for this sale; none keeps the listing's (else the buyer's, else the business default). */
    taxGroupId?: string | null;
    invoiceId?: string;
    customerSaleId?: string;
    customerSaleItemId?: string;
  },
) {
  const saved = await rpcMutation<InvoiceRecord>(
    rpcApi.invoices.createVehicleSaleInvoice,
    stripUndefined({
      id,
      soldToCustomerId: options.soldToCustomerId,
      soldPrice: options.soldPrice,
      soldAt: options.soldAt,
      paymentMethod: options.paymentMethod,
      taxGroupId: options.taxGroupId,
      language: options.language,
      issueDate: options.issueDate,
      dueDate: options.dueDate,
      notes: options.notes,
      invoiceId: options.invoiceId,
      customerSaleId: options.customerSaleId,
      customerSaleItemId: options.customerSaleItemId,
      clientMutationId: createClientMutationId(),
    }),
  );
  upsertRpcListRow("invoices.listInvoices", saved);
  // It sells the listing's vehicle first when the listing is not sold yet.
  invalidateRpc([...new Set([...INVOICE_RPC_QUERIES, ...LISTING_RPC_QUERIES])]);
  return saved;
}

export async function createVehicleRentalInvoice(
  id: string,
  options: InvoiceDraftOptions & {
    actualReturnAt?: string;
    returnMileage?: number;
    finalAmount?: number;
    damageNotes?: string;
    paymentMethod?: InvoicePaymentMethod;
    invoiceId?: string;
    customerSaleId?: string;
    customerSaleItemId?: string;
  },
) {
  const saved = await rpcMutation<InvoiceRecord>(
    rpcApi.invoices.createVehicleRentalInvoice,
    stripUndefined({
      id,
      actualReturnAt: options.actualReturnAt,
      returnMileage: options.returnMileage,
      finalAmount: options.finalAmount,
      damageNotes: options.damageNotes,
      paymentMethod: options.paymentMethod,
      language: options.language,
      issueDate: options.issueDate,
      dueDate: options.dueDate,
      notes: options.notes,
      invoiceId: options.invoiceId,
      customerSaleId: options.customerSaleId,
      customerSaleItemId: options.customerSaleItemId,
      clientMutationId: createClientMutationId(),
    }),
  );
  upsertRpcListRow("invoices.listInvoices", saved);
  // It closes the rental first when it is not completed yet, checking the vehicle out.
  invalidateRpc([...new Set([...INVOICE_RPC_QUERIES, ...RENTAL_RPC_QUERIES])]);
  return saved;
}

/** Issue a draft: the local service numbers it and copies the business profile onto it. */
export async function issueInvoice(id: string) {
  const saved = await rpcMutation<InvoiceRecord>(rpcApi.invoices.issueInvoice, {
    id,
    clientMutationId: createClientMutationId(),
  });
  upsertRpcListRow("invoices.listInvoices", saved);
  invalidateRpc(INVOICE_RPC_QUERIES);
  return saved;
}

export type DeliveryNoteOptions = {
  draft?: boolean;
  vehiclePlate?: string;
  loadingAddress?: string;
  unloadingAddress?: string;
  purpose?: DeliveryPurpose;
  dispatchDate?: string;
  dispatchTime?: string;
  notes?: string;
  language?: InvoiceLanguage;
  issueDate?: string;
};

/** Issue a δελτίο αποστολής for a customer sale (before goods move). */
export async function createDeliveryNote(
  saleId: string,
  options: DeliveryNoteOptions = {},
) {
  const saved = await rpcMutation<InvoiceRecord>(
    rpcApi.invoices.createDeliveryNote,
    stripUndefined({
      id: saleId,
      ...options,
      clientMutationId: createClientMutationId(),
    }),
  );
  upsertRpcListRow("invoices.listInvoices", saved);
  invalidateRpc(INVOICE_RPC_QUERIES);
  return saved;
}

/** Advance a delivery note through issued → in_transit → delivered. */
export async function updateDeliveryStatus(
  id: string,
  status: DeliveryStatus,
) {
  const saved = await rpcMutation<InvoiceRecord>(
    rpcApi.invoices.updateDeliveryStatus,
    { id, status, clientMutationId: createClientMutationId() },
  );
  upsertRpcListRow("invoices.listInvoices", saved);
  invalidateRpc(INVOICE_RPC_QUERIES);
  return saved;
}

/** Issue a credit note (πιστωτικό) that fully credits the given invoice. */
export async function createCreditNote(
  id: string,
  options: Pick<InvoiceDraftOptions, "language" | "issueDate" | "notes"> = {},
) {
  const saved = await rpcMutation<InvoiceRecord>(
    rpcApi.invoices.createCreditNote,
    stripUndefined({
      id,
      ...options,
      clientMutationId: createClientMutationId(),
    }),
  );
  upsertRpcListRow("invoices.listInvoices", saved);
  invalidateRpc(INVOICE_RPC_QUERIES);
  return saved;
}

export async function deleteInvoice(id: string) {
  const saved = await rpcMutation<{ success: boolean }>(
    rpcApi.invoices.deleteInvoice,
    { id, clientMutationId: createClientMutationId() },
  );
  removeRpcListRow("invoices.listInvoices", id);
  invalidateRpc(INVOICE_RPC_QUERIES);
  return saved;
}

export async function updateInvoiceLanguage(
  id: string,
  language: InvoiceLanguage,
) {
  const saved = await rpcMutation<InvoiceRecord>(
    rpcApi.invoices.updateInvoiceLanguage,
    { id, language, clientMutationId: createClientMutationId() },
  );
  upsertRpcListRow("invoices.listInvoices", saved);
  invalidateRpc(INVOICE_RPC_QUERIES);
  return saved;
}


/** The human/legal document number: sequential when present, publicId fallback. */
export function invoiceDisplayNumber(invoice: Pick<InvoiceRecord, "documentNumber" | "publicId">): string {
  return invoice.documentNumber ?? invoice.publicId;
}
