import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import type { BusinessDocumentKind } from "@/shared/business-documents";
import {
  invalidateRpc,
  removeRpcListRow,
  upsertRpcListRow,
} from "@/lib/query-client";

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
export type InvoiceLanguage = "el" | "en";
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
  // myDATA document-type code (Α.1138/2020, e.g. "1.1", "2.1", "5.1", "11.x").
  mydataDocType?: string | null;
  // Credit notes: publicId of the credited document.
  relatedInvoicePublicId?: string | null;
  // Transmission state (set by mydata.submitInvoice / cancelInvoice).
  mydataStatus?: "submitted" | "cancelled" | "failed" | null;
  mydataMark?: string | null;
  mydataUid?: string | null;
  mydataQrUrl?: string | null;
  mydataSubmittedAt?: number | null;
  mydataError?: string | null;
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
  options: InvoiceDraftOptions & {
    paymentMethod?: InvoicePaymentMethod;
    invoiceId?: string;
    customerSaleId?: string;
    customerSaleItemIds?: string[];
    stockMovementIds?: string[];
  },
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
      invoiceId: options.invoiceId,
      customerSaleId: options.customerSaleId,
      clientMutationId: createClientMutationId(),
    }),
  );
  upsertRpcListRow("invoices.listInvoices", saved);
  invalidateRpc(INVOICE_RPC_QUERIES);
  return saved;
}

export async function createVehicleSaleInvoice(
  id: string,
  options: InvoiceDraftOptions & {
    soldToCustomerId?: string;
    soldPrice?: number;
    soldAt?: string;
    paymentMethod?: InvoicePaymentMethod;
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
  invalidateRpc(INVOICE_RPC_QUERIES);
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
  invalidateRpc(INVOICE_RPC_QUERIES);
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


export type MydataSubmitResult = {
  status: string;
  mark?: string;
  uid?: string;
  qrUrl?: string;
};

/** Transmit an issued document to ΑΑΔΕ (explicit action; editor+). */
export async function submitInvoiceToMydata(id: string) {
  const result = await rpcMutation<MydataSubmitResult>(
    rpcApi.mydata.submitInvoice,
    { id, clientMutationId: createClientMutationId() },
  );
  invalidateRpc([...INVOICE_RPC_QUERIES]);
  return result;
}

/** Cancel a registered document at ΑΑΔΕ (owner/admin). */
export async function cancelInvoiceMydata(id: string) {
  const result = await rpcMutation<MydataSubmitResult>(
    rpcApi.mydata.cancelInvoice,
    { id, clientMutationId: createClientMutationId() },
  );
  invalidateRpc([...INVOICE_RPC_QUERIES]);
  return result;
}

export type MydataSettings = {
  enabled: boolean;
  configured: boolean;
  aadeUserId: string | null;
  subscriptionKeyMasked: string | null;
  environment: "sandbox" | "production" | null;
};

/** Save the org's AADE ERP-channel credentials (owner/admin). */
export async function saveMydataCredentials(payload: {
  aadeUserId: string;
  subscriptionKey: string;
  environment: "sandbox" | "production";
}) {
  const result = await rpcMutation<{
    configured: boolean;
    aadeUserId: string;
    subscriptionKeyMasked: string;
    environment: string;
  }>(rpcApi.mydata.saveCredentials, {
    ...payload,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(["mydata.getSettings"]);
  return result;
}

/** The human/legal document number: sequential when present, publicId fallback. */
export function invoiceDisplayNumber(invoice: Pick<InvoiceRecord, "documentNumber" | "publicId">): string {
  return invoice.documentNumber ?? invoice.publicId;
}
