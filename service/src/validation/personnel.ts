// Argument schemas for service/src/routes/personnel.ts — derived from every
// `args.*` read in the handlers. The handler takes what passes as given.
import {
  clockTime,
  dateString,
  idArg,
  notesText,
  money,
  mutationBase,
  noArgs,
  optionalIdArg,
  quantity,
  z,
} from "./common";
import { APPOINTMENT_MINUTES } from "../../../src/shared/schedule";
import { PERSONNEL_EMPLOYMENT_TYPES, PERSONNEL_PAY_TYPES, PERSONNEL_STATUSES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import { PERSONNEL_MAX } from "../../../src/shared/field-limits";

const upsertPersonnel = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    firstName: z.string().trim().min(1, "First and last name are required").max(PERSONNEL_MAX.name),
    lastName: z.string().trim().min(1, "First and last name are required").max(PERSONNEL_MAX.name),
    preferredName: z.string().max(PERSONNEL_MAX.name).optional().nullable(),
    // The official job title is optional.
    officialTitleUri: z.string().max(500).optional().nullable(),
    officialTitleCode: z.string().max(PERSONNEL_MAX.officialTitleCode).optional().nullable(),
    officialTitleLabelEn: z.string().max(PERSONNEL_MAX.officialTitleLabelEn).optional().nullable(),
    officialTitleLabelEl: z.string().max(PERSONNEL_MAX.officialTitleLabelEl).optional().nullable(),
    iscoCode: z.string().max(PERSONNEL_MAX.iscoCode).optional().nullable(),
    iscoGroup: z.string().max(PERSONNEL_MAX.iscoGroup).optional().nullable(),
    department: z.string().max(PERSONNEL_MAX.department).optional().nullable(),
    employmentType: z.enum(PERSONNEL_EMPLOYMENT_TYPES.values),
    employmentStatus: z.enum(PERSONNEL_STATUSES.values),
    startDate: dateString.optional().nullable(),
    endDate: dateString.optional().nullable(),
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
    salaryAmount: money.optional().nullable(),
    hourlyRate: money.optional().nullable(),
    email: z.string().max(PERSONNEL_MAX.email).optional().nullable(),
    phone: z.string().max(PERSONNEL_MAX.phone).optional().nullable(),
    taxId: z.string().max(PERSONNEL_MAX.taxId).optional().nullable(),
    socialInsuranceNumber: z.string().max(PERSONNEL_MAX.socialInsuranceNumber).optional().nullable(),
    emergencyContactName: z.string().max(PERSONNEL_MAX.emergencyContactName).optional().nullable(),
    emergencyContactPhone: z.string().max(PERSONNEL_MAX.phone).optional().nullable(),
    notes: notesText.optional().nullable(),
  })
  .passthrough();

export const personnelSchemas = {
  "personnel.listPersonnel": noArgs,
  "personnel.upsertPersonnel": upsertPersonnel,
  "personnel.deletePersonnel": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
