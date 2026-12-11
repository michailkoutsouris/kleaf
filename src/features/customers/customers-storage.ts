import { rpcMutation } from "@/lib/rpc-client";
import { publicIdWith } from "@/shared/public-ids";
import { api, type RpcResult } from "@/lib/rpc-api";
import { avatarUpload } from "@/lib/profile-image";

/** A customer as the service returns it (customers.ts customerResponse). */
export type Customer = RpcResult<"customers.listCustomers">[number];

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

export const saveCustomer = async (customerData: Partial<Customer>): Promise<Customer> => {
  const result = await rpcMutation(api.customers.upsertCustomer, {
    ...customerMutationArgs(customerData, customerData.id ?? publicIdWith("CUS")),
  });
  return result;
};

/** Saves an edit of `customer` (the row the window holds): fields the edit leaves out keep that row's values. */
export const updateCustomer = async (customer: Customer, edit: Partial<Customer>): Promise<Customer> =>
  rpcMutation(api.customers.upsertCustomer, {
    ...customerMutationArgs(edit, customer.id, customer),
    // The version the edit started from: a newer save from another window refuses this one.
    expectedVersion: customer.version,
  });

export const deleteCustomer = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(api.customers.deleteCustomer, {
    id,
    ...(cascade ? { cascade: true } : {}),
  });
};

/** Sets (an image) or removes (null) a customer's avatar; the server stores the image in the business file. */
export const updateCustomerAvatar = async (id: string, version: number, image: Blob | null): Promise<void> => {
  await rpcMutation(api.customers.updateCustomerAvatar, {
    id,
    expectedVersion: version,
    file: await avatarUpload(image),
  });
};
