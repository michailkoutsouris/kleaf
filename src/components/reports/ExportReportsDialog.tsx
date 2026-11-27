import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { Download, Loader2, X } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from "@/hooks/use-toast";
import { downloadCsv } from "@/lib/csv-export";
import { businessToday, formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { rpcApi, rpcQuery } from "@/lib/rpc-client";
import {
  AGG_LABELS,
  type ReportCatalog,
  type ReportResult,
  type SavedReportRecord,
  formatReportValue,
  reportSummary,
  resolveReportLabels,
} from "@/lib/reports-storage";
import { type ReportPdfSection, downloadReportPdf } from "@/components/reports/ReportPdf";

type ExportFormat = "pdf" | "csv";
const FORMATS: Array<{ value: ExportFormat; title: string; subtitle: string }> = [
  { value: "pdf", title: "PDF document", subtitle: "Print-ready report with chart and table" },
  { value: "csv", title: "CSV spreadsheet", subtitle: "Raw rows for a spreadsheet" },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "report";

interface ExportReportsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  saved: SavedReportRecord[];
  catalog: ReportCatalog | undefined;
  /** The business currency: a report with no rows totals zero in it. */
  currencyCode: string | null;
}

/** Exports one or more SAVED reports to PDF or CSV. Unsaved (live builder)
 *  reports are intentionally not exportable — the user must save first. */
export function ExportReportsDialog({
  open,
  onOpenChange,
  saved,
  catalog,
  currencyCode,
}: ExportReportsDialogProps) {
  const { toast } = useToast();
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  // Re-seed the selection (all reports) each time the dialog opens.
  useEffect(() => {
    if (open) setSelected(new Set(saved.map((r) => r.publicId)));
  }, [open, saved]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const chosen = useMemo(() => saved.filter((r) => selected.has(r.publicId)), [saved, selected]);
  const dateStamp = businessToday;

  const describe = (report: SavedReportRecord) => {
    const l = resolveReportLabels(catalog, report.config);
    const valueHeader = l.isCount ? t("Number of records") : `${t(AGG_LABELS[l.aggKey])} · ${t(l.metricLabel)}`;
    const groupHeader = t(l.groupLabel);
    const fmt = (v: number, currency: string | null) => formatReportValue(v, currency, l.money);
    const meta: Array<{ label: string; value: string }> = [
      { label: t("Data source"), value: t(l.sourceLabel) },
      { label: t("Measure"), value: valueHeader },
      { label: t("Group by"), value: groupHeader },
    ];
    const active = (report.config.filters ?? []).filter((f) => f.field && f.value);
    if (active.length) meta.push({ label: t("Filters"), value: active.map((f) => `${f.field}=${f.value}`).join(", ") });
    const range = report.config.dateRange;
    if (range?.from || range?.to) meta.push({ label: t("Date range"), value: `${range?.from || "…"} → ${range?.to || "…"}` });
    return { l, valueHeader, groupHeader, fmt, meta };
  };

  const runExport = async () => {
    if (chosen.length === 0) return;
    setBusy(true);
    try {
      const results = await Promise.all(
        chosen.map((r) => rpcQuery<ReportResult>(rpcApi.reports.getReportData, r.config as unknown as Record<string, unknown>)),
      );
      if (format === "pdf") {
        const sections: ReportPdfSection[] = chosen.map((report, i) => {
          const d = describe(report);
          const rows = results[i].rows;
          return {
            title: report.name,
            generatedAt: formatDate(new Date(), { dateStyle: "medium", timeStyle: "short" }),
            meta: d.meta,
            groupHeader: d.groupHeader,
            valueHeader: d.valueHeader,
            rows: rows.map((r) => ({ label: r.label, value: r.value, display: d.fmt(r.value, r.currency), count: r.count })),
            totalDisplay: reportSummary(results[i], d.l.money, currencyCode).total,
            recordsLabel: t("Records"),
            totalLabel: t("Total"),
          };
        });
        await downloadReportPdf(sections, `lm-korvin-reports-${dateStamp()}.pdf`);
      } else {
        // One CSV per report (data is per-report; sequential to satisfy browsers).
        for (let i = 0; i < chosen.length; i++) {
          const report = chosen[i];
          const d = describe(report);
          downloadCsv(
            `${slug(report.name)}-${dateStamp()}.csv`,
            [d.groupHeader, d.valueHeader, t("Records")],
            results[i].rows.map((r) => [r.label, d.l.money ? r.value.toFixed(2) : r.value, r.count]),
          );
          if (i < chosen.length - 1) await sleep(350);
        }
      }
      onOpenChange(false);
    } catch (err) {
      toast({
        title: t("Export reports"),
        description: err instanceof Error ? err.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const noneSaved = saved.length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogShell
        module="reports"
        title={t("Export reports")}
        description={t("Only saved reports can be exported")}
        contentClassName="sm:max-w-lg"
      >
        {noneSaved ? (
          <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t("Save a report first to export it.")}
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <p className="korvin-eyebrow mb-2">{t("Format")}</p>
              <RadioGroup value={format} onValueChange={(v) => setFormat(v as ExportFormat)} className="grid gap-2">
                {FORMATS.map((f) => (
                  <label
                    key={f.value}
                    htmlFor={`fmt-${f.value}`}
                    className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors ${format === f.value ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"}`}
                  >
                    <RadioGroupItem value={f.value} id={`fmt-${f.value}`} className="mt-0.5" />
                    <span className="space-y-0.5">
                      <span className="block text-sm font-medium">{t(f.title)}</span>
                      <span className="block text-xs text-muted-foreground">{t(f.subtitle)}</span>
                    </span>
                  </label>
                ))}
              </RadioGroup>
            </div>

            <div>
              <p className="korvin-eyebrow mb-2">{t("Select reports to export")}</p>
              <div className="grid gap-2">
                {saved.map((r) => {
                  const on = selected.has(r.publicId);
                  return (
                    <label
                      key={r.publicId}
                      className={`flex cursor-pointer items-center gap-3 rounded-md border p-2.5 text-sm transition-colors ${on ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"}`}
                    >
                      <Checkbox checked={on} onCheckedChange={() => toggle(r.publicId)} />
                      <span className="truncate">{r.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <FormDialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            <X />
            {t("Cancel")}
          </Button>
          <Button onClick={runExport} disabled={busy || noneSaved || chosen.length === 0}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download />}
            {busy ? t("Exporting…") : t("Export")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
