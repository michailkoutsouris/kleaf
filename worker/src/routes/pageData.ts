import { isPhonePrefixOnly, normalizePhoneToE164, type PhoneContext } from "../lib/geo";

// The customer row shape the pages read, shared by the handlers that embed a customer.
// Lenient phone normalization (parity with src/shared toCompatiblePhone): prefer
// E.164, else fall back to the trimmed value, dropping prefix-only/empty.
function toCompatiblePhone(value: unknown, ctx: PhoneContext = {}): string | undefined {
  const raw = value == null ? undefined : String(value);
  const normalized = normalizePhoneToE164(raw, ctx);
  if (normalized) return normalized;
  const next = (raw ?? "").trim();
  if (!next || isPhonePrefixOnly(next, ctx)) return undefined;
  return next;
}

/** A customer row in the snake_case shape the pages read. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapCustomer(row: any) {
  return {
    id: row.publicId, store_id: 0, customer_type: row.customerType ?? "individual", full_name: row.fullName,
    avatar_url: row.avatarUrl ?? null, company_name: row.companyName ?? null, tax_id: row.taxId ?? null,
    tax_office: row.taxOffice ?? null, tax_group_id: row.taxGroupId ?? null, email: row.email ?? null, phone: toCompatiblePhone(row.phone, { country: row.country, countryCode: row.countryCode }) ?? null,
    address: row.address ?? null, city: row.city ?? null, postal_code: row.postalCode ?? null, country: row.country ?? "GRC",
    customer_since: row.customerSince ?? new Date(row.createdAt).toISOString(), last_purchase_date: row.lastPurchaseDate ?? null,
    total_purchases: Number(row.totalPurchases ?? 0), total_visits: Number(row.totalVisits ?? 0),
    average_purchase_value: Number(row.averagePurchaseValue ?? 0), customer_segment: row.customerSegment ?? "new",
    preferred_contact_method: row.preferredContactMethod ?? "email", marketing_consent: Boolean(row.marketingConsent),
    notes: row.notes ?? null, is_active: row.isActive !== false, created_at: new Date(row.createdAt).toISOString(),
    updated_at: new Date(row.updatedAt ?? row.createdAt).toISOString(), created_by: 0, version: 1,
  };
}
