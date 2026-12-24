import { rpcMutation } from "@/lib/rpc-client";
import { api, type RpcResult } from "@/lib/rpc-api";
import { avatarUpload } from "@/lib/profile-image";

export type Customer = RpcResult<"customers.listCustomers">[number];

/** The save arguments: the dialog's full values; an empty or null field is cleared, the service replaces the row. */
function customerMutationArgs(values: Partial<Customer>, id: string | undefined) {
  return {
    id,
    customerType: values.customerType,
    fullName: values.fullName ?? "",
    companyName: values.companyName || undefined,
    taxId: values.taxId || undefined,
    taxOffice: values.taxOffice || undefined,
    email: values.email || undefined,
    phone: values.phone || undefined,
    address: values.address || undefined,
    city: values.city || undefined,
    postalCode: values.postalCode || undefined,
    region: values.region || undefined,
    country: values.country ?? "",
    preferredContactMethod: values.preferredContactMethod,
    marketingConsent: Boolean(values.marketingConsent),
    notes: values.notes || undefined,
    priceListId: values.priceListId || undefined,
    creditLimit: values.creditLimit ?? undefined,
    taxGroupId: values.taxGroupId || undefined,
  };
}

export const saveCustomer = async (values: Partial<Customer>): Promise<Customer> =>
  rpcMutation(api.customers.upsertCustomer, customerMutationArgs(values, values.id));

/** Saves the dialog's full values over `customer` (the row the window holds). */
export const updateCustomer = async (customer: Pick<Customer, "id" | "version">, values: Partial<Customer>): Promise<Customer> =>
  rpcMutation(api.customers.upsertCustomer, {
    ...customerMutationArgs(values, customer.id),
    // The version the edit started from: a newer save from another window refuses this one.
    expectedVersion: customer.version,
  });

export const deleteCustomer = async (id: string, options: { cascade?: boolean } = {}): Promise<void> => {
  await rpcMutation(api.customers.deleteCustomer, { id, ...options });
};

/** Sets (an image) or removes (null) a customer's avatar; the server stores the image in the business file. */
export const updateCustomerAvatar = async (id: string, version: number, image: Blob | null): Promise<void> => {
  await rpcMutation(api.customers.updateCustomerAvatar, {
    id,
    expectedVersion: version,
    file: await avatarUpload(image),
  });
};
