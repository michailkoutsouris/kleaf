// Argument schemas for service/src/routes/personnel.ts — derived from every
// `args.*` read in the handlers. Types/bounds only; buildPayload keeps its own
// domain-specific "X is required" errors.
import {
  clockTime,
  dateString,
  idArg,
  longText,
  money,
  mutationBase,
  noArgs,
  optionalIdArg,
  quantity,
  shortText,
  z,
} from "./common";
import { APPOINTMENT_MINUTES } from "../../../src/shared/schedule";
import { PERSONNEL_EMPLOYMENT_TYPES, PERSONNEL_PAY_TYPES, PERSONNEL_STATUSES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

const upsertPersonnel = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    firstName: z.string().min(1).max(150),
    lastName: z.string().min(1).max(150),
    preferredName: shortText.optional().nullable(),
    // The official job title is optional.
    officialTitleUri: z.string().max(500).optional().nullable(),
    officialTitleCode: z.string().max(100).optional().nullable(),
    officialTitleLabelEn: z.string().max(300).optional().nullable(),
    officialTitleLabelEl: z.string().max(300).optional().nullable(),
    iscoCode: z.string().max(50).optional().nullable(),
    iscoGroup: shortText.optional().nullable(),
    department: shortText.optional().nullable(),
    workLocation: shortText.optional().nullable(),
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
    email: z.string().max(320).optional().nullable(),
    phone: z.string().max(64).optional().nullable(),
    taxId: z.string().max(64).optional().nullable(),
    socialInsuranceNumber: z.string().max(64).optional().nullable(),
    emergencyContactName: shortText.optional().nullable(),
    emergencyContactPhone: z.string().max(64).optional().nullable(),
    notes: longText.optional().nullable(),
  })
  .passthrough();

export const personnelSchemas = {
  "personnel.listPersonnel": noArgs,
  "personnel.upsertPersonnel": upsertPersonnel,
  "personnel.deletePersonnel": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
