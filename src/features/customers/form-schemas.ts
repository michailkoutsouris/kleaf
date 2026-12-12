// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { argsOf, withEmailShape, regionField, requiredCountrySchema, normalizeOptionalPhoneField } from "@/lib/validation";

export const customerSchema = argsOf("customers.upsertCustomer")
  .pick({
    customerType: true,
    fullName: true,
    companyName: true,
    taxId: true,
    taxOffice: true,
    phone: true,
    address: true,
    city: true,
    postalCode: true,
    preferredContactMethod: true,
    marketingConsent: true,
    notes: true,
  })
  .extend({
    /** The business country (alpha-2): a phone with no country of its own is read in it. */
    businessCountry: z.string().optional(),
    email: withEmailShape(argsOf("customers.upsertCustomer").shape.email),
    region: regionField,
    country: requiredCountrySchema,
  })
  .transform((data, ctx) => {
    const phone = normalizeOptionalPhoneField(data.phone ?? undefined, { country: data.country, businessCountry: data.businessCountry }, ctx, ["phone"]);
    return phone === z.NEVER ? z.NEVER : { ...data, phone };
  });
