// Argument schemas for service/src/routes/crm.ts (CRM-lite leads pipeline).
import { calendarDate, dateString, idArg, money, mutationBase, optionalIdArg, shortText, z } from "./common";
import { LEAD_STAGES, LOGGED_LEAD_ACTIVITY_KINDS } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import { LEAD_MAX } from "../../../src/shared/field-limits";

export const crmSchemas = {
  "crm.listLeads": z.object({ stage: z.string().max(20).optional().nullable() }).passthrough(),
  "crm.listActivities": z.object({ leadId: idArg }).passthrough(),
  "crm.listDueFollowUps": z
    .object({ onOrBefore: calendarDate })
    .passthrough(),
  "crm.upsertLead": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      title: z.string().trim().min(1, "A lead title is required").max(LEAD_MAX.title),
      customerId: optionalIdArg.nullable(),
      contactName: z.string().max(LEAD_MAX.contactName).optional().nullable(),
      companyName: z.string().max(LEAD_MAX.companyName).optional().nullable(),
      phone: z.string().max(64).optional().nullable(),
      email: z.string().max(LEAD_MAX.email).optional().nullable(),
      source: z.string().max(50).optional().nullable(),
      valueEstimate: money.optional().nullable(),
      nextFollowUpAt: dateString.optional().nullable(),
      notes: z.string().max(LEAD_MAX.notes).optional().nullable(),
    })
    .passthrough(),
  "crm.updateLeadStage": z
    .object({
      ...mutationBase,
      id: idArg,
      stage: z.enum(LEAD_STAGES.values),
      lostReason: shortText.optional().nullable(),
    })
    .passthrough(),
  "crm.addActivity": z
    .object({
      ...mutationBase,
      leadId: idArg,
      kind: z.enum(LOGGED_LEAD_ACTIVITY_KINDS),
      body: z.string().trim().min(1, "The activity needs a description").max(LEAD_MAX.notes),
      happenedAt: z.number().optional().nullable(),
    })
    .passthrough(),
  "crm.convertLead": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "crm.deleteLead": z.object({ ...mutationBase, id: idArg }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
