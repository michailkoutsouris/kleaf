import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";
import { avatarUpload } from "@/lib/profile-image";

/** A customer as the service returns it (customers.ts customerResponse). */
export interface Customer {
  id: string;
  customerType: "individual" | "business";
  fullName: string;
  avatarUrl?: string | null;
  companyName?: string | null;
  taxId?: string | null;
  taxOffice?: string | null;
  email?: string | null;
  phone?: string | null;
  countryCode?: string | null;
  address?: string | null;
  city?: string | null;
  postalCode?: string | null;
  /** ISO alpha-3; none on a customer made from a lead that named no country. */
  country?: string | null;
  customerSince: string;
  lastPurchaseDate?: string | null;
  totalPurchases: number;
  totalVisits: number;
  averagePurchaseValue: number;
  customerSegment: "new" | "regular" | "vip" | "inactive";
  preferredContactMethod: "email" | "phone" | "sms";
  marketingConsent: boolean;
  notes?: string | null;
  priceListId?: string | null;
  creditLimit?: number | null;
  /** A tax group that overrides the items' groups on this customer's sales (an exempt one marks them exempt). */
  taxGroupId?: string | null;
  isActive: boolean;
  createdAt: number;
  updatedAt?: number | null;
  /** The server row's version: an edit sends it back so a stale save is refused. */
  version?: number;
}

export interface CustomerStats {
  total_customers: number;
  new_customers: number;
  regular_customers: number;
  vip_customers: number;
  inactive_customers: number;
  avg_purchase_value: number;
  total_revenue: number;
  new_this_month: number;
}

/**
 * The save arguments: the edit over the saved customer, so a partial edit
 * never clears a field it leaves out. Only the price list, credit limit and
 * tax group take null from the edit as "clear".
 */
function customerMutationArgs(edit: Partial<Customer>, id: string, saved?: Customer | null) {
  const pick = <K extends keyof Customer>(key: K) => edit[key] ?? saved?.[key];
  const clearable = <K extends "priceListId" | "creditLimit" | "taxGroupId">(key: K) =>
    edit[key] !== undefined ? edit[key] : saved?.[key];
  return {
    id,
    customerType: pick("customerType") ?? "individual",
    fullName: pick("fullName") ?? "",
    companyName: pick("companyName") || undefined,
    taxId: pick("taxId") || undefined,
    taxOffice: pick("taxOffice") || undefined,
    email: pick("email") || undefined,
    phone: pick("phone") || undefined,
    address: pick("address") || undefined,
    city: pick("city") || undefined,
    postalCode: pick("postalCode") || undefined,
    country: pick("country"),
    customerSegment: pick("customerSegment") ?? "new",
    preferredContactMethod: pick("preferredContactMethod") ?? "email",
    marketingConsent: Boolean(pick("marketingConsent")),
    notes: pick("notes") || undefined,
    priceListId: clearable("priceListId") || undefined,
    creditLimit: clearable("creditLimit") ?? undefined,
    taxGroupId: clearable("taxGroupId") || undefined,
  };
}

export const getCustomers = (): Promise<Customer[]> => rpcQuery<Customer[]>(api.customers.listCustomers);

const getCustomerById = (id: string): Promise<Customer | null> =>
  rpcQuery<Customer | null>(api.customers.getCustomer, { id });

export const saveCustomer = async (customerData: Partial<Customer>): Promise<Customer> => {
  const result = await rpcMutation<Customer>(api.customers.upsertCustomer, {
    ...customerMutationArgs(customerData, customerData.id ?? publicIdWith("CUS")),
  });
  return result;
};

export const updateCustomer = async (
  id: string,
  customerData: Partial<Customer>,
): Promise<Customer> => {
  // Merge over the current server row so a partial patch never clears
  // unspecified fields.
  const existing = await getCustomerById(id);
  const result = await rpcMutation<Customer>(api.customers.upsertCustomer, {
    ...customerMutationArgs(customerData, id, existing),
    // The version the edit started from, not the server's current one:
    // a newer save from another window must refuse this one.
    ...(customerData.version != null ? { expectedVersion: customerData.version } : {}),
  });
  return result;
};

export const deleteCustomer = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(api.customers.deleteCustomer, {
    id,
    ...(cascade ? { cascade: true } : {}),
  });
};

/** The customer fields an import can fill, each from one column of the file. */
export const CUSTOMER_IMPORT_FIELDS = [
  { field: "fullName", label: "Full Name", required: true },
  { field: "companyName", label: "Company Name", required: false },
  { field: "taxId", label: "Tax ID", required: false },
  { field: "taxOffice", label: "Tax Office", required: false },
  { field: "email", label: "Email", required: false },
  { field: "phone", label: "Phone", required: false },
  { field: "address", label: "Address", required: false },
  { field: "city", label: "City", required: false },
  { field: "postalCode", label: "Postal code", required: false },
  { field: "country", label: "Country", required: true },
  { field: "notes", label: "Notes", required: false },
] as const;

export type CustomerImportField = (typeof CUSTOMER_IMPORT_FIELDS)[number]["field"];

/** Sets (an image) or removes (null) a customer's avatar; the server stores the image in the business file. */
export const updateCustomerAvatar = async (id: string, image: Blob | null): Promise<void> => {
  await rpcMutation(api.customers.updateCustomerAvatar, {
    id,
    file: await avatarUpload(image),
  });
};
