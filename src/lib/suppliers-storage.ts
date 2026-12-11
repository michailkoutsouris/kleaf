import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { SUPPLIER_PAYMENT_METHODS, SUPPLIER_PAYMENT_TERMS, SUPPLIER_TYPES } from "@/shared/vocabularies";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";
import { avatarUpload } from "@/lib/profile-image";

type InventorySupplierStatus = "active" | "inactive" | "pending";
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

export interface InventorySupplier {
  id: string;
  /** The version this record was loaded at: a save on an older one is refused. */
  version?: number;
  name: string;
  legalName?: string;
  avatarUrl?: string | null;
  taxId?: string;
  taxOffice?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  website?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  country?: string;
  status?: InventorySupplierStatus; // Optional - defaults to active
  supplierType: InventorySupplierType;
  paymentTerms: InventorySupplierPaymentTerms;
  paymentMethod: InventorySupplierPaymentMethod;
  creditLimit?: number;
  currency: string;
  bankName?: string;
  bankIban?: string;
  rating?: number;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  contacts?: InventorySupplierContact[];
  itemCount?: number;
  productCount?: number;
  openOrderCount?: number;
}

export const getInventorySuppliers = async (params?: {
  q?: string;
  status?: InventorySupplierStatus;
  limit?: number;
}): Promise<InventorySupplier[]> => {
  return rpcQuery<InventorySupplier[]>(
    api.inventory.listInventorySuppliers,
    { q: params?.q, status: params?.status, limit: params?.limit },
  );
};

export const getInventorySupplierById = async (
  id: string,
): Promise<InventorySupplier | null> => {
  return rpcQuery<InventorySupplier | null>(api.inventory.getInventorySupplier, { id });
};

export const saveInventorySupplier = async (
  supplier: Partial<InventorySupplier>,
): Promise<InventorySupplier> => {
  const supplierId = supplier.id ?? publicIdWith("SUP");
  const saved = await rpcMutation<InventorySupplier>(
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
export const updateInventorySupplierAvatar = async (id: string, image: Blob | null): Promise<void> => {
  await rpcMutation(api.inventory.updateInventorySupplierAvatar, {
    id,
    file: await avatarUpload(image),
  });
};
