// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import { argsOf } from "@/lib/validation";

// CRM: a lead and an activity logged on it.
export const leadSchema = argsOf("crm.upsertLead").pick({ title: true, contactName: true, companyName: true, email: true, notes: true });
export const leadActivitySchema = argsOf("crm.addActivity").pick({ body: true });
