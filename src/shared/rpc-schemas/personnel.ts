import { amount, calendarDate, clockTime, deleteArgs, emailArg, idArg, inOrder, money, mutationBase, noArgs, notesText, optionalIdArg, phoneArg, quantity, shortText, z } from "./common";
import { APPOINTMENT_MINUTES } from "../schedule";
import { PERSONNEL_EMPLOYMENT_TYPES, PERSONNEL_PAY_TYPES, PERSONNEL_STATUSES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { PERSONNEL_MAX } from "../field-limits";

/** An hourly rate is far below a salary's bound (MONEY_MAX). */
const HOURLY_RATE_MAX = 999_999.99;

const upsertPersonnel = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    firstName: z.string().trim().min(1, "First name is required").max(PERSONNEL_MAX.name),
    lastName: z.string().trim().min(1, "Last name is required").max(PERSONNEL_MAX.name),
    preferredName: z.string().trim().max(PERSONNEL_MAX.name).optional().nullable(),
    // The official job title is optional; one that is picked comes from ESCO.
    officialTitleUri: shortText.startsWith("http://data.europa.eu/esco/occupation/", "Official title must come from ESCO").optional().nullable(),
    officialTitleCode: z.string().trim().max(PERSONNEL_MAX.officialTitleCode).optional().nullable(),
    officialTitleLabelEn: z.string().trim().max(PERSONNEL_MAX.officialTitleLabelEn).optional().nullable(),
    officialTitleLabelEl: z.string().trim().max(PERSONNEL_MAX.officialTitleLabelEl).optional().nullable(),
    iscoCode: z.string().trim().max(PERSONNEL_MAX.iscoCode).optional().nullable(),
    iscoGroup: z.string().trim().max(PERSONNEL_MAX.iscoGroup).optional().nullable(),
    department: z.string().trim().max(PERSONNEL_MAX.department).optional().nullable(),
    employmentType: z.enum(PERSONNEL_EMPLOYMENT_TYPES.values),
    employmentStatus: z.enum(PERSONNEL_STATUSES.values),
    startDate: calendarDate.optional().nullable(),
    endDate: calendarDate.optional().nullable(),
    weeklyHours: quantity.optional().nullable(),
    workingHours: z
      .record(
        z.string(),
        z.object({
          enabled: z.boolean(),
          start: clockTime,
          end: clockTime,
          breakStart: clockTime
            .optional()
            .nullable(),
          breakEnd: clockTime
            .optional()
            .nullable(),
        }),
      )
      .optional()
      .nullable(),
    bookableServiceIds: z.array(idArg).max(500).optional().nullable(),
    bookableServiceOverrides: z
      .record(
        idArg,
        z.object({
          durationMinutes: z.number().int().min(APPOINTMENT_MINUTES.min).max(APPOINTMENT_MINUTES.max).optional().nullable(),
          price: money.optional().nullable(),
        }),
      )
      .optional()
      .nullable(),
    calendarColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional()
      .nullable(),
    payType: z.enum(PERSONNEL_PAY_TYPES.values).optional().nullable(),
    salaryAmount: amount.optional().nullable(),
    hourlyRate: amount.max(HOURLY_RATE_MAX).optional().nullable(),
    email: emailArg,
    phone: phoneArg,
    // Stored compact: separators dropped, letters upper case.
    taxId: z
      .string()
      .max(PERSONNEL_MAX.taxId)
      .transform((value) => value.replace(/[\s./-]/g, "").toUpperCase())
      .optional()
      .nullable(),
    socialInsuranceNumber: z.string().trim().max(PERSONNEL_MAX.socialInsuranceNumber).optional().nullable(),
    emergencyContactName: z.string().trim().max(PERSONNEL_MAX.emergencyContactName).optional().nullable(),
    emergencyContactPhone: phoneArg,
    notes: notesText.optional().nullable(),
  })
  .passthrough()
  .refine(...inOrder("startDate", "endDate", "End date must be after start date"));

export const personnelSchemas = {
  "personnel.listPersonnel": noArgs,
  "personnel.upsertPersonnel": upsertPersonnel,
  "personnel.deletePersonnel": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
