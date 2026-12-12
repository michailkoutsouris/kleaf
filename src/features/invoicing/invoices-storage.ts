import { rpcMutation } from "@/lib/rpc-client";
import type { BusinessDocumentKind, DocumentNotice } from "@/shared/business-documents";
import type { LineTax } from "@/shared/tax-engine";
import type { Language } from "@/shared/i18n-core";
import type { EnumValue } from "@/shared/vocabulary";
import type { DELIVERY_PURPOSES, DELIVERY_STATUSES, PaymentMethod } from "@/shared/vocabularies";
import { api } from "@/lib/rpc-api";

export type InvoiceSourceType =
  | "customer_sale"
  | "vehicle_repair_order"
  | "vehicle_sale_listing"
  | "vehicle_rental"
  | "invoice_credit"
  | "customer_sale_delivery";

/** The business document kinds an invoice record holds (quotes are the fifth, kept apart). */
export type InvoiceDocumentKind = Exclude<BusinessDocumentKind, "quote">;

export type DeliveryPurpose = EnumValue<typeof DELIVERY_PURPOSES>;

export type DeliveryStatus = EnumValue<typeof DELIVERY_STATUSES>;

type DeliveryDetails = {
  vehiclePlate?: string | null;
  loadingAddress?: string | null;
  unloadingAddress?: string | null;
  purpose?: DeliveryPurpose | null;
  dispatchDate?: string | null;
  dispatchTime?: string | null;
  status?: DeliveryStatus | null;
  deliveredAt?: number | null;
};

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
  /** The tax group and taxes the source line was saved with (none on a delivery note's unpriced line). */
  taxGroupId: string | null;
  taxes: LineTax[];
};

type InvoiceTotals = {
  netAmount: number;
  vatAmount: number;
  discountAmount: number;
  grossAmount: number;
  payableAmount: number;
  currency: string;
};

type InvoiceLabels = {
  title: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  issuer: string;
  customer: string;
  contactName: string;
  taxId: string;
  taxOffice: string;
  /** What the business registry's number is called (the business file's wording, in the document language); absent where it has none. */
  registryNumber?: string;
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
  paymentMethods: Record<PaymentMethod, string>;
};

type InvoiceSourceMetadataItem = {
  label: string;
  value: string;
};

// The service keeps an invoice's snapshots, lines, totals and labels as untyped
// JSON, so a returned row is read as an InvoiceRecord (shapes in this file).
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
  language: Language;
  issueDate: string;
  dueDate?: string;
  currency: string;
  paymentMethod?: PaymentMethod;
  issuerSnapshot: InvoicePartySnapshot;
  customerSnapshot: InvoicePartySnapshot;
  lineItems: InvoiceLineItem[];
  totals: InvoiceTotals;
  labels: InvoiceLabels;
  sourceMetadata?: InvoiceSourceMetadataItem[];
  notes?: string;
  createdAt: number;
  updatedAt?: number;
  version?: number;
  // The validity notice it was issued with: non-fiscal with the preset's
  // notice, Other's neutral notice, or none.
  notice?: DocumentNotice;
  // Set when a create-reversal cancels the document; the legal numbered row
  // is never deleted, only voided.
  cancelledAt?: number | null;
};

type InvoiceDraftOptions = {
  /** Saved unnumbered, for issueInvoice to issue later. */
  draft?: boolean;
  language?: Language;
  issueDate?: string;
  dueDate?: string;
  notes?: string;
};

function stripUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T;
}


export async function createCustomerSaleInvoice(
  id: string,
  options: InvoiceDraftOptions & { kind?: "invoice" | "receipt" },
) {
  const saved = await rpcMutation(
    api.invoices.createCustomerSaleInvoice,
    stripUndefined({
      id,
      ...options,
    }),
  );
  return saved as InvoiceRecord;
}

export async function createRepairOrderInvoice(
  id: string,
  options: InvoiceDraftOptions & { paymentMethod?: PaymentMethod },
) {
  const saved = await rpcMutation(
    api.invoices.createRepairOrderInvoice,
    stripUndefined({ id, ...options }),
  );
  return saved as InvoiceRecord;
}

export async function createVehicleSaleInvoice(
  id: string,
  options: InvoiceDraftOptions & {
    soldToCustomerId?: string;
    soldPrice?: number;
    soldAt?: string;
    paymentMethod?: PaymentMethod;
    /** The listing's tax group for this sale; none keeps the listing's (else the buyer's, else the business default). */
    taxGroupId?: string | null;
    invoiceId?: string;
    customerSaleId?: string;
    customerSaleItemId?: string;
  },
) {
  const saved = await rpcMutation(
    api.invoices.createVehicleSaleInvoice,
    stripUndefined({ id, ...options }),
  );
  return saved as InvoiceRecord;
}

export async function createVehicleRentalInvoice(
  id: string,
  options: InvoiceDraftOptions & {
    actualReturnAt?: string;
    returnMileage?: number;
    finalAmount?: number;
    damageNotes?: string;
    paymentMethod?: PaymentMethod;
    invoiceId?: string;
    customerSaleId?: string;
    customerSaleItemId?: string;
  },
) {
  const saved = await rpcMutation(
    api.invoices.createVehicleRentalInvoice,
    stripUndefined({ id, ...options }),
  );
  return saved as InvoiceRecord;
}

/** Issue a draft: the local service numbers it and copies the business profile onto it. */
export async function issueInvoice(id: string, version: number | undefined) {
  const saved = await rpcMutation(api.invoices.issueInvoice, {
    id,
    expectedVersion: version,
  });
  return saved as InvoiceRecord;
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
  language?: Language;
  issueDate?: string;
};

/** Issue a δελτίο αποστολής for a customer sale (before goods move). */
export async function createDeliveryNote(
  saleId: string,
  options: DeliveryNoteOptions = {},
) {
  const saved = await rpcMutation(
    api.invoices.createDeliveryNote,
    stripUndefined({
      id: saleId,
      ...options,
    }),
  );
  return saved as InvoiceRecord;
}

/** Advance a delivery note through issued → in_transit → delivered. */
export async function updateDeliveryStatus(
  id: string,
  version: number | undefined,
  status: DeliveryStatus,
) {
  const saved = await rpcMutation(
    api.invoices.updateDeliveryStatus,
    { id, expectedVersion: version, status },
  );
  return saved as InvoiceRecord;
}

/** Issue a credit note (πιστωτικό) that fully credits the given invoice. */
export async function createCreditNote(
  id: string,
  options: Pick<InvoiceDraftOptions, "language" | "issueDate" | "notes"> = {},
) {
  const saved = await rpcMutation(
    api.invoices.createCreditNote,
    stripUndefined({
      id,
      ...options,
    }),
  );
  return saved as InvoiceRecord;
}

export async function deleteInvoice(id: string, options: { cascade?: boolean } = {}) {
  const saved = await rpcMutation(
    api.invoices.deleteInvoice,
    { id, ...options },
  );
  return saved;
}

export async function updateInvoiceLanguage(
  id: string,
  version: number | undefined,
  language: Language,
) {
  const saved = await rpcMutation(
    api.invoices.updateInvoiceLanguage,
    { id, expectedVersion: version, language },
  );
  return saved as InvoiceRecord;
}

