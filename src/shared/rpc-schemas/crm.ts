import { calendarDate, deleteArgs, emailArg, idArg, money, mutationBase, notesText, optionalIdArg, phoneArg, shortText, z } from "./common";
import { LEAD_SOURCES, LEAD_STAGES, LOGGED_LEAD_ACTIVITY_KINDS } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { LEAD_MAX, NOTES_MAX } from "../field-limits";

export const crmSchemas = {
  "crm.listLeads": z.object({ stage: z.enum(LEAD_STAGES.values).optional().nullable() }).passthrough(),
  "crm.listActivities": z.object({ leadId: idArg }).passthrough(),
  "crm.listDueFollowUps": z
    .object({ onOrBefore: calendarDate })
    .passthrough(),
  "crm.upsertLead": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      title: z.string().trim().min(1, "Title is required.").max(LEAD_MAX.title),
      customerId: optionalIdArg.nullable(),
      contactName: z.string().trim().max(LEAD_MAX.contactName).optional().nullable(),
      companyName: z.string().trim().max(LEAD_MAX.companyName).optional().nullable(),
      phone: phoneArg,
      email: emailArg,
      source: z.enum(LEAD_SOURCES.values).optional().nullable(),
      valueEstimate: money.optional().nullable(),
      nextFollowUpAt: calendarDate.optional().nullable(),
      notes: notesText.optional().nullable(),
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
      body: z.string().trim().min(1, "Say what happened.").max(NOTES_MAX),
      happenedAt: z.number().optional().nullable(),
    })
    .passthrough(),
  "crm.convertLead": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "crm.deleteLead": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
