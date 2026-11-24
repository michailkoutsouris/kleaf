// Argument schemas for worker/src/routes/schedules.ts. Types/bounds only —
// the handler enforces referential checks (saved report exists, recipients
// deduped/validated, cadence-day coherence).
import { idArg, mutationBase, noArgs, optionalIdArg, z } from "./common";

export const schedulesSchemas: Record<string, z.ZodTypeAny> = {
  "schedules.listSchedules": noArgs,
  "schedules.saveSchedule": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      kind: z.enum(["report", "low_stock", "receivables", "expiring_lots", "count_due", "followups_due"]),
      savedReportId: optionalIdArg,
      name: z.string().max(200).optional().nullable(),
      cadence: z.enum(["daily", "weekly", "monthly"]),
      dayOfWeek: z.number().int().min(1).max(7).optional().nullable(),
      dayOfMonth: z.number().int().min(1).max(28).optional().nullable(),
      hourLocal: z.number().int().min(0).max(23),
      recipients: z.array(z.string().max(320)).min(1).max(10),
      enabled: z.boolean().optional(),
    })
    .passthrough(),
  "schedules.deleteSchedule": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "schedules.runNow": z.object({ ...mutationBase, id: idArg }).passthrough(),
};
