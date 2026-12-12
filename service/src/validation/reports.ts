// Argument schemas for service/src/routes/reports.ts. Types/bounds only — the
// handler enforces registry membership (which source/metric/dimension names are
// real) since zod can't know the server-side whitelist.
import { deleteArgs, mutationBase, noArgs, optionalIdArg, pageSize, z, keyText, referenceText } from "./common";
import type { RpcTable } from "../routes/types";
import { REPORT_NAME_MAX, LIST_MAX } from "../../../src/shared/field-limits";
import { REPORT_AGGREGATIONS, REPORT_CHART_TYPES } from "../../../src/shared/vocabularies";

const metricSelector = z.object({
  field: keyText,
  agg: z.enum(REPORT_AGGREGATIONS.values),
});

const reportQuery = z
  .object({
    source: keyText,
    metric: metricSelector,
    groupBy: keyText,
    filters: z
      .array(
        z.object({
          field: keyText,
          value: z.union([referenceText, z.number()]).nullable().optional(),
        }),
      )
      .max(20)
      .optional(),
    dateRange: z
      .object({
        from: keyText.optional().nullable(),
        to: keyText.optional().nullable(),
      })
      .optional(),
    sort: keyText.optional(),
    limit: pageSize(LIST_MAX.reportRows),
  })
  .passthrough();


/** A saved report's definition: the query plus how it is drawn. */
const savedReportConfig = reportQuery.extend({ chartType: z.enum(REPORT_CHART_TYPES.values) });
export type SavedReportConfig = z.infer<typeof savedReportConfig>;

export const reportsSchemas = {
  "reports.getReportSchema": noArgs,
  "reports.getFilterOptions": z
    .object({ source: keyText, field: keyText })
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
  "reports.deleteReport": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
