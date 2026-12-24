import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { FieldSection, useFormFill } from "@/components/ui/field";
import { DownloadIcon, FileTextIcon, TableIcon } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { RadioOptionCard } from "@/components/ui/radio-option-card";
import { EmptyState } from "@/components/ui/state";
import { downloadCsv } from "@/lib/csv-export";
import { LIST_MAX } from "@/shared/field-limits";
import { fileName } from "@/shared/file-name";
import { useBusiness } from "@/context/BusinessContext";
import { RECORD_DATE_TIME, businessToday, csvAmount, formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { rpcQuery } from "@/lib/rpc-client";
import {
  type ReportCatalog,
  type ReportResult,
  type SavedReportRecord,
  formatReportValue,
  reportRows,
  reportSummary,
  resolveReportLabels,
} from "./reports-storage";
import { type ReportPdfSection, downloadReportPdf } from "./ReportPdf";
import { InsetList, CheckboxRow } from "@/components/ui/list";
import { api } from "@/lib/rpc-api";
import { errorToast } from "@/lib/errors";

type ExportFormat = "pdf" | "csv";
const FORMATS: Array<{ value: ExportFormat; title: string; subtitle: string; icon: typeof FileTextIcon }> = [
  { value: "pdf", title: "PDF document", subtitle: "Print-ready report with chart and table", icon: FileTextIcon },
  { value: "csv", title: "CSV spreadsheet", subtitle: "Raw rows for a spreadsheet", icon: TableIcon },
];


interface ExportReportsDialogProps {
  open: boolean;
  onClose: () => void;
  saved: SavedReportRecord[];
  catalog: ReportCatalog | undefined;
  /** The business currency: a report with no rows totals zero in it. */
  currencyCode: string | null;
}

/** Exports one or more SAVED reports to PDF or CSV. Unsaved (live builder)
 *  reports are intentionally not exportable — the user must save first. */
export function ExportReportsDialog({
  open,
  onClose,
  saved,
  catalog,
  currencyCode,
}: ExportReportsDialogProps) {
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  // Re-seed the selection (all reports) each time the dialog opens.
  useFormFill(open, [saved], () => {
    setSelected(new Set(saved.map((r) => r.publicId)));
  });

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const chosen = useMemo(() => saved.filter((r) => selected.has(r.publicId)), [saved, selected]);
  const { timeZone } = useBusiness();

  const describe = (report: SavedReportRecord, result: ReportResult) => {
    const l = resolveReportLabels(catalog, report.config, result);
    const fmt = (v: number, currency: string | null) => formatReportValue(v, currency, l.money);
    return { l, valueHeader: l.valueLabel, groupHeader: l.groupLabel, fmt, meta: l.meta };
  };

  const runExport = async () => {
    if (chosen.length === 0) return;
    setBusy(true);
    try {
      const results = await Promise.all(
        // A file takes every group, not the page's largest ones.
        chosen.map((r) => rpcQuery(api.reports.getReportData, { ...r.config, limit: LIST_MAX.reportRows })),
      );
      if (format === "pdf") {
        const sections: ReportPdfSection[] = chosen.map((report, i) => {
          const d = describe(report, results[i]);
          return {
            title: report.name,
            generatedAt: formatDate(new Date(), RECORD_DATE_TIME),
            meta: d.meta,
            groupHeader: d.groupHeader,
            valueHeader: d.valueHeader,
            rows: reportRows(results[i]).map((r) => ({ label: r.label, value: r.value, display: d.fmt(r.value, r.currency), count: r.count })),
            totalDisplay: reportSummary(results[i], d.l.money, currencyCode).total,
            recordsLabel: t("Records"),
            totalLabel: t("Total"),
          };
        });
        await downloadReportPdf(sections, fileName(`kleaf-reports-${businessToday(timeZone)}`, "pdf"));
      } else {
        // One CSV per report; the desktop app asks where to save each in turn.
        for (let i = 0; i < chosen.length; i++) {
          const report = chosen[i];
          const d = describe(report, results[i]);
          downloadCsv(
            fileName(`${report.name} ${businessToday(timeZone)}`, "csv"),
            [d.groupHeader, d.valueHeader, t("Records")],
            reportRows(results[i]).map((r) => [r.label, d.l.money ? csvAmount(r.value, r.currency ?? currencyCode) : r.value, r.count]),
          );
        }
      }
      onClose();
    } catch (err) {
      errorToast(t("Export reports"), err);
    } finally {
      setBusy(false);
    }
  };

  const noneSaved = saved.length === 0;

  return (
    <FormDialogShell open={open} onClose={onClose} showsMoney
      title={t("Export reports")}
      description={t("Only saved reports can be exported")}
      
    >
      {noneSaved ? (
        <EmptyState density="compact" icon={<DownloadIcon />} title={t("Save a report first to export it.")} />
      ) : (
        <div>
          <FieldSection title={t("Format")} stacked>
            <div role="radiogroup" aria-label={t("Format")} className="grid gap-2 grid-cols-2">
              {FORMATS.map((f) => (
                <RadioOptionCard
                  key={f.value}
                  selected={format === f.value}
                  icon={f.icon}
                  title={t(f.title)}
                  description={t(f.subtitle)}
                  onSelect={() => setFormat(f.value)}
                />
              ))}
            </div>
          </FieldSection>

          <FieldSection title={t("Select reports to export")} stacked>
            <InsetList>
              {saved.map((r) => (
                <CheckboxRow key={r.publicId} row checked={selected.has(r.publicId)} onCheckedChange={() => toggle(r.publicId)}>
                  {r.name}
                </CheckboxRow>
              ))}
            </InsetList>
          </FieldSection>
        </div>
      )}

      <FormDialogFooter cancel="Cancel" busy={busy}>
        <Button type="submit" onClick={runExport} loading={busy} disabled={noneSaved || chosen.length === 0}>
          <DownloadIcon />
          {t("Export")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}
