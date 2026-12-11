import { rpcMutation } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { SUPPLIER_PAYMENT_METHODS, SUPPLIER_PAYMENT_TERMS, SUPPLIER_TYPES } from "@/shared/vocabularies";
import { publicIdWith } from "@/shared/public-ids";
import { api, type RpcResult } from "@/lib/rpc-api";
import { avatarUpload } from "@/lib/profile-image";

export type InventorySupplierType = EnumValue<typeof SUPPLIER_TYPES>;
export type InventorySupplierPaymentMethod = EnumValue<typeof SUPPLIER_PAYMENT_METHODS>;
export type InventorySupplierPaymentTerms = EnumValue<typeof SUPPLIER_PAYMENT_TERMS>;

export interface InventorySupplierContact {
  id?: string;
  name: string;
  role?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  isPrimary?: boolean;
  notes?: string;
}

/** A supplier as inventory.listInventorySuppliers returns it. */
export type InventorySupplier = RpcResult<"inventory.listInventorySuppliers">[number];

/** A supplier with its contacts (inventory.getInventorySupplier). */
export type InventorySupplierDetail = NonNullable<RpcResult<"inventory.getInventorySupplier">>;

export const saveInventorySupplier = async (
  supplier: Partial<InventorySupplier> & { contacts?: InventorySupplierContact[] },
) => {
  const supplierId = supplier.id ?? publicIdWith("SUP");
  const saved = await rpcMutation(
    api.inventory.upsertInventorySupplier,
    {
      id: supplierId,
      name: supplier.name || "",
      legalName: supplier.legalName,
      taxId: supplier.taxId,
      taxOffice: supplier.taxOffice,
      email: supplier.email,
      phone: supplier.phone || undefined,
      mobile: supplier.mobile || undefined,
      website: supplier.website,
      address: supplier.address,
      city: supplier.city,
      postalCode: supplier.postalCode,
      country: supplier.country || undefined,
      status: supplier.status,
      supplierType: supplier.supplierType,
      paymentTerms: supplier.paymentTerms,
      paymentMethod: supplier.paymentMethod,
      creditLimit: supplier.creditLimit,
      currency: supplier.currency,
      bankName: supplier.bankName,
      bankIban: supplier.bankIban,
      rating: supplier.rating,
      notes: supplier.notes,
      contacts: supplier.contacts?.map((contact) => ({
        id: contact.id ? String(contact.id) : undefined,
        name: contact.name,
        role: contact.role,
        email: contact.email,
        phone: contact.phone || undefined,
        mobile: contact.mobile || undefined,
        isPrimary: contact.isPrimary,
        notes: contact.notes,
      })),
      ...(supplier.version != null ? { expectedVersion: supplier.version } : {}),
    },
  );
  return saved;
};

export const deleteInventorySupplier = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(api.inventory.deleteInventorySupplier, {
    id,
    ...(cascade ? { cascade: true } : {}),
  });
};

/** Sets (an image) or removes (null) a supplier's avatar; the server stores the image in the business file. */
export const updateInventorySupplierAvatar = async (id: string, version: number, image: Blob | null): Promise<void> => {
  await rpcMutation(api.inventory.updateInventorySupplierAvatar, {
    id,
    expectedVersion: version,
    file: await avatarUpload(image),
  });
};
