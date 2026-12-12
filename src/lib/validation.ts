// The window's form helpers. Each form schema lives in its feature
// (src/features/<id>/form-schemas.ts) and picks its fields from the RPC it
// saves through; these add only how the window reads what was typed.
import * as z from "zod";

import { t } from "./i18n";
import type { RpcName } from "../shared/rpc-catalogue";
import { rpcSchemas } from "../shared/rpc-schemas";
import { normalizeCountryToAlpha3 } from "../shared/country";
import { normalizeCurrencyCode } from "../shared/currency";
import { ADDRESS_MAX, COUNTRY_MAX, CURRENCY_MAX } from "../shared/field-limits";
import {
  isPhonePrefixOnly,
  resolvePhoneInput,
  type PhoneContext,
} from "../shared/phone";

const INVALID_COUNTRY_MESSAGE = "Please select a valid country";
const INVALID_CURRENCY_MESSAGE = "Please select a valid currency";
const INVALID_PHONE_MESSAGE = "Invalid phone number";

/** A typed number: blank is left out, a number string becomes its number, anything else is refused by `schema`. */
export const numberString = <S extends z.ZodTypeAny>(schema: S) =>
  z.preprocess((value) => {
    if (typeof value !== "string") return value ?? undefined;
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : trimmed;
  }, schema);

export function normalizeOptionalPhoneField(
  value: string | undefined,
  context: PhoneContext,
  ctx: z.RefinementCtx,
  path: Array<string | number>,
) {
  const rawValue = value?.trim() ?? "";

  if (!rawValue || isPhonePrefixOnly(rawValue, context)) {
    return undefined;
  }

  const resolution = resolvePhoneInput(rawValue, context);
  if (resolution.status === "resolved") return resolution.e164;
  // No country to read it in (an Other business, no record country): kept as typed, as the service does.
  if (!resolution.defaultCountryAlpha2 && !resolution.normalizedInput.startsWith("+")) return rawValue;
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path,
    message: INVALID_PHONE_MESSAGE,
  });
  return z.NEVER;
}

export const requiredCountrySchema = z
  .string()
  .max(COUNTRY_MAX)
  .trim()
  .min(2, "Country is required")
  .transform((value, ctx) => {
    const normalized = normalizeCountryToAlpha3(value);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: INVALID_COUNTRY_MESSAGE,
      });
      return z.NEVER;
    }

    return normalized;
  });

export const optionalCountrySchema = z
  .string()
  .max(COUNTRY_MAX)
  .trim()
  .optional()
  .transform((value, ctx) => {
    const normalizedValue = value?.trim() ?? "";

    if (!normalizedValue) {
      return undefined;
    }

    const normalized = normalizeCountryToAlpha3(normalizedValue);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: INVALID_COUNTRY_MESSAGE,
      });
      return z.NEVER;
    }

    return normalized;
  });

export const currencyCodeSchema = z
  .string()
  .max(CURRENCY_MAX)
  .trim()
  .transform((value, ctx) => {
    const normalized = normalizeCurrencyCode(value);

    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: INVALID_CURRENCY_MESSAGE,
      });
      return z.NEVER;
    }

    return normalized;
  });

/**
 * Each string field's longest length in a form schema, for its input's
 * maxLength, so a form states a limit only in its schema.
 */
export function maxLengths<S extends z.ZodTypeAny>(schema: S): Partial<Record<keyof z.input<S>, number>> {
  const unwrap = (type: z.ZodTypeAny): z.ZodTypeAny =>
    type instanceof z.ZodEffects
      ? unwrap(type.innerType())
      : type instanceof z.ZodOptional || type instanceof z.ZodNullable
        ? unwrap(type.unwrap())
        : type instanceof z.ZodDefault
          ? unwrap(type.removeDefault())
          : type instanceof z.ZodPipeline
            ? unwrap(type._def.out)
            : type;
  const object = unwrap(schema);
  if (!(object instanceof z.ZodObject)) return {};
  const limits: Record<string, number> = {};
  for (const [key, field] of Object.entries(object.shape as z.ZodRawShape)) {
    const text = unwrap(field);
    if (text instanceof z.ZodString && text.maxLength != null) limits[key] = text.maxLength;
  }
  return limits as Partial<Record<keyof z.input<S>, number>>;
}

type ArgsShape<S> = S extends z.ZodObject<infer Shape extends z.ZodRawShape> ? Shape : S extends z.ZodEffects<infer Inner> ? ArgsShape<Inner> : never;
type FormShape<Shape extends z.ZodRawShape> = { [K in keyof Shape]: Shape[K] extends z.ZodNullable<infer Inner extends z.ZodTypeAny> ? Inner : Shape[K] };
type FormObject<S> = ArgsShape<S> extends infer Shape extends z.ZodRawShape ? z.ZodObject<FormShape<Shape>> : never;

/**
 * An argument object (or one of its nested objects, a line or a contact) as a
 * form fills it in: a form leaves a blank field out rather than sending null,
 * so null is not one of its values. Object-wide refinements are left behind.
 */
export function formObject<S>(schema: S): FormObject<S> {
  let object = schema as z.ZodTypeAny;
  while (object instanceof z.ZodEffects) object = object.innerType();
  const shape = (object as z.AnyZodObject).shape as z.ZodRawShape;
  return z.object(Object.fromEntries(Object.entries(shape).map(([key, field]) => [key, field instanceof z.ZodNullable ? field.unwrap() : field]))) as FormObject<S>;
}

/**
 * The arguments of the RPC `name` as a form fills them in. A form that saves
 * through it picks its fields from here, so a field's limit, enum, trimming
 * and "is required" are the service's own; the form adds only how the window
 * reads a typed value (a phone in the record's country, a country name, a
 * number typed as text, an email's shape, a date picker left blank).
 */
export const argsOf = <N extends RpcName>(name: N): FormObject<(typeof rpcSchemas)[N]> => formObject<(typeof rpcSchemas)[N]>(rpcSchemas[name]);

/** `field`, refused with `message` when left out or blank. */
export const required = <S extends z.ZodTypeAny>(field: S, message: string) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    field.refine((value: z.output<S>): value is NonNullable<z.output<S>> => value !== undefined && value !== null, message),
  );

/** A date picker's value checked by `field`: left blank, it says `message`. */
export const requiredDate = <S extends z.ZodTypeAny>(field: S, message: string) => z.string().min(1, message).pipe(field);

/** A region the AddressFields group shows; customers and suppliers keep none, so it is never sent. */
export const regionField = z.string().trim().max(ADDRESS_MAX.region).optional();

/** An email field with the shape the window checks (the service takes any text within the limit). */
export const withEmailShape = <S extends z.ZodTypeAny>(field: S) =>
  field.refine((value: unknown) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value)), "Invalid email format");

/** Every issue a schema finds, by its top-level field, with translated messages. */
export const validationIssues = (schema: z.ZodTypeAny, data: unknown): Array<{ field: string; message: string }> => {
  const result = schema.safeParse(data);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({
        field: String(issue.path[0] ?? ""),
        message: issueText(issue),
      }));
};

/**
 * A refusal in the interface language. A text over its limit names the limit,
 * read from the schema's own .max(), so no message restates a number.
 */
export function issueText(issue: z.ZodIssue): string {
  return issue.code === "too_big" && issue.type === "string"
    ? t("Use at most {{max}} characters.", { max: String(issue.maximum) })
    : t(issue.message);
}
