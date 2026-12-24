// Shared building blocks for per-module RPC argument schemas.
//
// Philosophy: the schema is the one home of a field's type, bounds, enum,
// trimming and "is required" (with its message); the handler takes what passes
// as given. Business formats the window alone checks (email shape, phone
// format, country spelling) stay out. Every object schema uses  so a
// field a schema missed is never silently stripped (handlers read explicit
// fields and never spread raw args into the DB, so extra keys are inert).
import { isEmailAddress } from "../mailto";
import * as z from "zod";

import { MAX_CURRENCY_DECIMALS, MONEY_MAX } from "../currency";
import { PERCENT, QUANTITY, roundTo } from "../rounding";
import { ADDRESS_MAX, CONTACT_MAX, LINE_MAX, NOTES_MAX, PRICE_LIST_MAX, SUPPLIER_LINK_MAX, TAX_IDENTITY_MAX } from "../field-limits";
import { DATE_RE } from "../business-dates";
import { TIME_RE, WEEKDAY_KEYS } from "../schedule";
import { IMPORT_LIMITS } from "../import-limits";
import type { ImportField } from "../import-fields";
import { RECURRENCE_LIMITS } from "../recurrence";
import { RECURRENCE_FREQUENCIES } from "../vocabularies";

/** A publicId-style identifier ("CUS-…"). */
export const idArg = z.string().min(1).max(64);
export const optionalIdArg = idArg.optional().nullable();
/** An id the owner must pick, refused with `message` (shown under the picker) when left out. */
export const pickedId = (message: string) => z.string().min(1, message).max(64);

const clientMutationId = z.string().max(200).optional();
const expectedVersion = z.number().int().positive().optional();

/** Fields every mutation may carry. */
export const mutationBase = {
  clientMutationId,
  expectedVersion,
};

/**
 * Every record delete: the record, its version, and `cascade` to remove the
 * operational dependents the delete guard would otherwise refuse over (a
 * record with no guard ignores it).
 */
export const deleteArgs = z
  .object({ ...mutationBase, id: idArg, cascade: z.boolean().optional() });

/** A key, code, colour, time or zone name the window takes from a list or a picker; never typed prose. */
export const keyText = z.string().max(100);
/** A reference the caller makes up: a dedupe key, a source record's number, a filter value. */
export const referenceText = z.string().max(200);
export const shortText = z.string().max(500);
export const mediumText = z.string().max(5_000);
export const longText = z.string().max(50_000);
/** A record's notes, as long as the window's NotesSection lets them be. */
export const notesText = z.string().trim().max(NOTES_MAX);
/** One order or document line's description, and its notes. */
export const lineText = { description: z.string().trim().max(LINE_MAX.description), notes: z.string().trim().max(LINE_MAX.notes) };

/** A party's address, as customers, suppliers, locations and the window's AddressFields group take it. */
export const addressArgs = {
  address: z.string().trim().max(ADDRESS_MAX.address).optional().nullable(),
  city: z.string().trim().max(ADDRESS_MAX.city).optional().nullable(),
  postalCode: z.string().trim().max(ADDRESS_MAX.postalCode).optional().nullable(),
  region: z.string().trim().max(ADDRESS_MAX.region).optional().nullable(),
};

/** A party's tax identity, as customers, suppliers and the window's TaxIdFields group take it. */
export const taxIdentityArgs = {
  // Free text: the window warns about a mistyped tax ID (lib/tax-id-warning) and never refuses it.
  taxId: z.string().max(TAX_IDENTITY_MAX.taxId).optional().nullable(),
  taxOffice: z.string().trim().max(TAX_IDENTITY_MAX.taxOffice).optional().nullable(),
};

/** A phone number as typed; the window reads it in the record's country before sending. */
export const phoneArg = z.string().trim().max(CONTACT_MAX.phone).optional().nullable();
/** An email address, blank or one plain address (isEmailAddress): the forms that pick it check the same shape. */
export const emailArg = z
  .string()
  .trim()
  .toLowerCase()
  .max(CONTACT_MAX.email)
  .refine((value) => value === "" || isEmailAddress(value), "Invalid email format")
  .optional()
  .nullable();

/** An amount the owner types: the same bound as the window's MoneyInput (MONEY_MAX). */
export const money = z.number().finite().min(-MONEY_MAX, "Amount too large").max(MONEY_MAX, "Amount too large");
/** An amount that can't be negative (a price, a limit, a threshold). */
export const amount = money.min(0, "Amount cannot be negative");
/** An expense's amount (a bill's, a recurring expense's): strictly positive (so 3-decimal currencies can record sub-cent amounts). */
export const expenseAmount = money.gt(0, "Amount must be greater than 0");
/** A document line's unit price, on every kind of line: 0 or more (a refund is a credit note, never a negative line). */
export const linePrice = z
  .number({ invalid_type_error: "Unit price must be valid" })
  .finite()
  .min(0, "Unit price cannot be negative")
  .max(MONEY_MAX, "Unit price is too large");
/**
 * A quantity, a count or a total the window computed from typed amounts:
 * wider than one typed amount, since many lines add up past it.
 */
export const quantity = z.number().finite().min(-1_000_000_000_000).max(1_000_000_000_000);
/** A document line's quantity: at least the smallest unit (QUANTITY), so rounding never turns it into none. */
export const lineQuantity = z
  .number({ invalid_type_error: "Quantity must be greater than zero" })
  .min(QUANTITY.min, "Quantity must be greater than zero")
  .max(QUANTITY.max, "Quantity is too large");
/** A percentage: a tax rate or a discount, 0 to 100. */
export const percent = z.number().finite().min(PERCENT.min).max(PERCENT.max);

/** A calendar date, YYYY-MM-DD, that exists (no 30 February, and no year 0 to 99, which JavaScript takes for 1900 to 1999). */
export const calendarDate = z
  .string()
  .regex(DATE_RE, "Invalid date format")
  .refine((value) => {
    const at = new Date(`${value}T00:00:00Z`);
    return !value.startsWith("00") && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(value);
  }, "Invalid date format")
  .describe("YYYY-MM-DD");

/**
 * A moment: an ISO date-time ("2026-03-15T09:30", seconds and a zone
 * optional) or a date alone (an all-day calendar event). Agents call the
 * same RPCs with no window form in front, so the format is checked here.
 */
export const dateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/, "Invalid date/time")
  .refine((value) => !Number.isNaN(new Date(value).getTime()) && calendarDate.safeParse(value.slice(0, 10)).success, "Invalid date/time")
  .describe("YYYY-MM-DDTHH:MM or YYYY-MM-DD");
/** A moment that needs its hour: an appointment's start. */
export const dateAndTime = dateTime.refine((value) => value.includes("T"), "Invalid date/time").describe("YYYY-MM-DDTHH:MM");
/** A moment as epoch milliseconds, up to the last one a Date holds. */
export const epochMs = z.number().int().positive().max(8.64e15);

/**
 * A refinement refusing `later` before `earlier` (dates or moments), or at
 * the same moment when `strictly`, shown under `later`; either left out
 * passes. A form and its RPC both apply it:
 * `.refine(...inOrder("startDate", "endDate", "End date must be after start date"))`.
 */
export const inOrder = (
  earlier: string,
  later: string,
  message: string,
  { strictly = false } = {},
): [(data: Record<string, unknown>) => boolean, { message: string; path: string[] }] => [
  (data) => {
    const from = data[earlier] ? new Date(String(data[earlier])).getTime() : Number.NaN;
    const to = data[later] ? new Date(String(data[later])).getTime() : Number.NaN;
    return !(strictly ? to <= from : to < from);
  },
  { message, path: [later] },
];

/**
 * A refinement refusing a line's discount above its quantity × unit price,
 * rounded as money is (to cents, or to mils), shown under the discount; a
 * line with either figure left out passes. A form and its RPC both apply it.
 */
export const discountWithinLine: [
  (line: { quantity?: number | null; unitPrice?: number | null; discountAmount?: number | null }) => boolean,
  { message: string; path: string[] },
] = [
  ({ quantity, unitPrice, discountAmount }) =>
    quantity == null || unitPrice == null || [2, MAX_CURRENCY_DECIMALS].some((decimals) => (discountAmount ?? 0) <= roundTo(quantity * unitPrice, decimals)),
  { message: "Discount cannot exceed line total", path: ["discountAmount"] },
];

/** A tax group from the settings (its id); none follows the defaults. */
export const taxGroupId = z.string().max(64).optional().nullable();

/** A time of day on the 24-hour clock, HH:MM. */
export const clockTime = z.string().regex(TIME_RE, "Expected an HH:MM time").describe("HH:MM");

/** One day's hours (DayHours in src/shared/schedule.ts). */
export const dayHours = z.object({
  open: z.boolean(),
  from: clockTime,
  to: clockTime,
  breakFrom: clockTime.optional().nullable(),
  breakTo: clockTime.optional().nullable(),
});
/** A week of hours keyed by ISO weekday ("1" Monday to "7" Sunday); any other key is refused. */
export const weekHours = <T extends z.ZodTypeAny>(day: T) => z.record(z.enum(WEEKDAY_KEYS), day);

/** A list's page size, at most `max`; the handler takes it as given and fills in its own default when left out. */
export const pageSize = (max: number) => z.number().int().min(1).max(max).optional();

/** An args object with no expected fields; anything sent is dropped. */
export const noArgs = z.object({});

// A file the import wizard read: its rows (the header row left out) as text
// cells, and the column each field takes. The wizard refuses files over the
// same row and column limits (src/shared/import-limits.ts) before sending.
const importColumn = z.number().int().min(0).max(IMPORT_LIMITS.columns - 1);

/** An import kind's preview (a read) and import (a mutation): each field (src/shared/import-fields.ts) may take a column, a required one must. */
export function importSchemas(fields: readonly ImportField[], extra: z.ZodRawShape = {}) {
  const mapping = Object.fromEntries(fields.map(({ field, required }) => [field, required ? importColumn : importColumn.nullish()]));
  const request = {
    rows: z.array(z.array(z.string().max(5_000)).max(IMPORT_LIMITS.columns)).min(1).max(IMPORT_LIMITS.rows),
    mapping: z.object(mapping),
    fileName: z.string().max(255).optional(),
    ...extra,
  };
  return {
    preview: z.object(request),
    import: z.object({ ...mutationBase, ...request }),
  };
}

/**
 * A bulk change (src/shared/bulk-change.ts): the records, each at the version
 * it was read at, the fields all of them get, and one of `prices` set to an
 * amount or moved by a percent. As many at once as an import takes.
 */
export const bulkChangeArgs = <Fields extends z.ZodRawShape, Price extends string>(set: Fields, prices: [Price, ...Price[]]) => {
  const field = z.enum(prices);
  const { min, max } = PRICE_LIST_MAX.adjustment;
  return z.object({
    clientMutationId,
    items: z.array(z.object({ id: idArg, expectedVersion: z.number().int().positive() })).min(1).max(IMPORT_LIMITS.rows),
    set: z.object(set).optional(),
    price: z.union([z.object({ field, amount }), z.object({ field, percent: z.number().min(min).max(max) })]).optional(),
  });
};

export { z };

/** A repeat, within the limits calendar events and staff availability share (src/shared/recurrence.ts). */
export const recurrenceArg = z.object({
  frequency: z.enum(RECURRENCE_FREQUENCIES.values),
  interval: z.number().int().min(RECURRENCE_LIMITS.interval.min).max(RECURRENCE_LIMITS.interval.max),
  until: calendarDate.optional().nullable(),
  count: z.number().int().min(RECURRENCE_LIMITS.count.min).max(RECURRENCE_LIMITS.count.max).optional().nullable(),
  weekdays: z.array(z.number().int().min(1).max(7)).max(7).optional().nullable(),
});

/**
 * One supplier an inventory item or a catalog entry is bought from: the same
 * fields, bounds and flag name (`isPrimary`) for both (SupplierLinkCard).
 */
export const supplierLinkFields = {
  supplierId: idArg, // handlers 404 on unknown suppliers
  supplierSku: z.string().trim().max(SUPPLIER_LINK_MAX.supplierSku).optional().nullable(),
  costPrice: amount.optional().nullable(),
  leadTimeDays: z.number().int().min(0).max(3650).optional().nullable(),
  minimumOrderQty: z.number().min(1).max(999_999).optional().nullable(),
  isPrimary: z.boolean().optional().nullable(),
};
