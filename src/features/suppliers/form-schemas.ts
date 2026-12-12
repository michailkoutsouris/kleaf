// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { argsOf, formObject, regionField, optionalCountrySchema, currencyCodeSchema, normalizeOptionalPhoneField, maxLengths } from "@/lib/validation";
import { supplierContact } from "@/shared/rpc-schemas/suppliers";
import { RECORD_LIST_MAX, SUPPLIER_MAX } from "@/shared/field-limits";

const supplierArgs = argsOf("suppliers.upsertSupplier");
const supplierContactForm = formObject(supplierContact);
const inventorySupplierContactSchema = supplierContactForm.extend({
  // A contact row left without a name is not sent (SupplierDialog), so a sent one has one.
  name: z.string().trim().min(1).max(SUPPLIER_MAX.contactName),
});
export const SUPPLIER_CONTACT_MAX = maxLengths(inventorySupplierContactSchema);

export const inventorySupplierProfileSchema = supplierArgs
  .pick({
    name: true,
    legalName: true,
    taxId: true,
    taxOffice: true,
    supplierType: true,
    notes: true,
    rating: true,
    phone: true,
    mobile: true,
    website: true,
    address: true,
    city: true,
    postalCode: true,
    paymentTerms: true,
    paymentMethod: true,
    creditLimit: true,
    bankName: true,
    bankIban: true,
    email: true,
  })
  .extend({
    /** The business country (alpha-2): a phone with no country of its own is read in it. */
    businessCountry: z.string().optional(),
    region: regionField,
    country: optionalCountrySchema,
    // None named: the supplier takes the business currency.
    currency: currencyCodeSchema.optional(),
    contacts: z.array(inventorySupplierContactSchema).max(RECORD_LIST_MAX.supplierContacts),
  })
  .transform((data, ctx) => {
    const phoneIn = { country: data.country, businessCountry: data.businessCountry };
    const phone = normalizeOptionalPhoneField(data.phone ?? undefined, phoneIn, ctx, ["phone"]);
    const mobile = normalizeOptionalPhoneField(data.mobile ?? undefined, phoneIn, ctx, ["mobile"]);
    const contacts = data.contacts.map((contact, index) => ({
      ...contact,
      phone: normalizeOptionalPhoneField(contact.phone ?? undefined, phoneIn, ctx, ["contacts", index, "phone"]),
      mobile: normalizeOptionalPhoneField(contact.mobile ?? undefined, phoneIn, ctx, ["contacts", index, "mobile"]),
    }));
    if (phone === z.NEVER || mobile === z.NEVER || contacts.some((contact) => contact.phone === z.NEVER || contact.mobile === z.NEVER)) return z.NEVER;
    return { ...data, phone, mobile, contacts };
  });
