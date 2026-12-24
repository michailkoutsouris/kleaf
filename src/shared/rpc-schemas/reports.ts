// Argument schemas for service/src/routes/reports.ts. Types/bounds only — the
// handler enforces registry membership (which source/metric/dimension names are
// real) since zod can't know the server-side whitelist.
import { calendarDate, deleteArgs, idArg, inOrder, mutationBase, noArgs, optionalIdArg, pageSize, z, keyText, referenceText } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import { REPORT_NAME_MAX, LIST_MAX } from "../field-limits";
import { REPORT_AGGREGATIONS, REPORT_CHART_TYPES } from "../vocabularies";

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
        from: calendarDate.optional().nullable(),
        to: calendarDate.optional().nullable(),
      })
      .refine(...inOrder("from", "to", "End date must be on or after the start date"))
      .optional(),
    // Left out: time groups read in label order, the others by value, largest first.
    sort: z.enum(["value_desc", "value_asc", "label_asc", "label_desc"]).optional(),
    limit: pageSize(LIST_MAX.reportRows),
  });


/** A saved report's definition: the query plus how it is drawn. */
const savedReportConfig = reportQuery.extend({ chartType: z.enum(REPORT_CHART_TYPES.values) });
export type SavedReportConfig = z.infer<typeof savedReportConfig>;

export const reportsSchemas = {
  "reports.getReportSchema": noArgs,
  "reports.getFilterOptions": z
    .object({ source: keyText, field: keyText }),
  "reports.getReportData": reportQuery,
  "reports.getProfit": z.object({ from: calendarDate, to: calendarDate }),
  "reports.listReports": noArgs,
  "reports.getReport": z.object({ id: idArg }),
  "reports.saveReport": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      name: z.string().trim().min(1, "Report name is required").max(REPORT_NAME_MAX),
      config: savedReportConfig,
    }),
  "reports.deleteReport": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
