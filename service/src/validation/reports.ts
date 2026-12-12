// Argument schemas for service/src/routes/reports.ts. Types/bounds only — the
// handler enforces registry membership (which source/metric/dimension names are
// real) since zod can't know the server-side whitelist.
import { idArg, mutationBase, noArgs, optionalIdArg, pageSize, z } from "./common";
import type { RpcTable } from "../routes/types";
import { REPORT_NAME_MAX } from "../../../src/shared/field-limits";

const metricSelector = z.object({
  field: z.string().max(64),
  agg: z.enum(["sum", "avg", "min", "max", "count"]),
});

const reportQuery = z
  .object({
    source: z.string().max(64),
    metric: metricSelector,
    groupBy: z.string().max(64),
    filters: z
      .array(
        z.object({
          field: z.string().max(64),
          value: z.union([z.string().max(200), z.number()]).nullable().optional(),
        }),
      )
      .max(20)
      .optional(),
    dateRange: z
      .object({
        from: z.string().max(32).optional().nullable(),
        to: z.string().max(32).optional().nullable(),
      })
      .optional(),
    sort: z.string().max(32).optional(),
    limit: pageSize(1000),
  })
  .passthrough();

export const REPORT_CHART_TYPES = ["bar", "line", "area", "pie", "table"] as const;

/** A saved report's definition: the query plus how it is drawn. */
const savedReportConfig = reportQuery.extend({ chartType: z.enum(REPORT_CHART_TYPES) });
export type SavedReportConfig = z.infer<typeof savedReportConfig>;

export const reportsSchemas = {
  "reports.getReportSchema": noArgs,
  "reports.getFilterOptions": z
    .object({ source: z.string().max(64), field: z.string().max(64) })
    .passthrough(),
  "reports.getReportData": reportQuery,
  "reports.listReports": noArgs,
  "reports.getReport": z.object({ id: optionalIdArg }).passthrough(),
  "reports.saveReport": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      name: z.string().trim().min(1, "Report name is required").max(REPORT_NAME_MAX),
      config: savedReportConfig,
    })
    .passthrough(),
  "reports.deleteReport": z.object({ ...mutationBase, id: idArg }).passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
