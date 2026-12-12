import type { DocumentIssueKind } from "@/shared/vocabularies";
import { rpcMutation } from "@/lib/rpc-client";
import type { Language } from "@/shared/i18n-core";
import type { DeliveryPurpose, DeliveryStatus, PaymentMethod } from "@/shared/vocabularies";
import { api, type RpcResult } from "@/lib/rpc-api";

/** An invoice record as the service sends it; its JSON columns are typed by src/shared/business-documents.ts. */
export type InvoiceRecord = RpcResult<"invoices.listInvoices">[number];

type InvoiceDraftOptions = {
  /** Saved unnumbered, for issueInvoice to issue later. */
  draft?: boolean;
  language?: Language;
  issueDate?: string;
  dueDate?: string;
  notes?: string;
};

export async function createCustomerSaleInvoice(
  id: string,
  options: InvoiceDraftOptions & { kind?: DocumentIssueKind },
) {
  const saved = await rpcMutation(
    api.invoices.createCustomerSaleInvoice,
    {
      id,
      ...options,
    },
  );
  return saved;
}

export async function createRepairOrderInvoice(
  id: string,
  options: InvoiceDraftOptions & { paymentMethod?: PaymentMethod },
) {
  const saved = await rpcMutation(
    api.invoices.createRepairOrderInvoice,
    { id, ...options },
  );
  return saved;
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
    { id, ...options },
  );
  return saved;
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
    { id, ...options },
  );
  return saved;
}

/** Issue a draft: the local service numbers it and copies the business profile onto it. */
export async function issueInvoice(id: string, version: number | undefined) {
  const saved = await rpcMutation(api.invoices.issueInvoice, {
    id,
    expectedVersion: version,
  });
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
    {
      id: saleId,
      ...options,
    },
  );
  return saved;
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
  return saved;
}

/** Issue a credit note (πιστωτικό) that fully credits the given invoice. */
export async function createCreditNote(
  id: string,
  options: Pick<InvoiceDraftOptions, "language" | "issueDate" | "notes"> = {},
) {
  const saved = await rpcMutation(
    api.invoices.createCreditNote,
    {
      id,
      ...options,
    },
  );
  return saved;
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
  return saved;
}

