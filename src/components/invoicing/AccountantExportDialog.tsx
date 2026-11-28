import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Download, X } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { accountantCsvFiles } from "@/lib/accountant-export";
import { getAccountantExport } from "@/lib/accountant-storage";
import { downloadBlob, type CsvFormat } from "@/lib/csv-export";
import { businessTodayDate, numberFormat } from "@/lib/formats";
import { t } from "@/lib/i18n";

/** First/last day of the PREVIOUS month in the business time zone — the range accountants usually want. */
function previousMonthRange(): { from: string; to: string } {
  const today = businessTodayDate();
  const first = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const last = new Date(today.getFullYear(), today.getMonth(), 0);
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { from: iso(first), to: iso(last) };
}

/** The computer's number format decides the starting choice: a comma decimal goes with a semicolon separator. */
function localeCsvFormat(): CsvFormat {
  const decimal = numberFormat().formatToParts(1.5).find((part) => part.type === "decimal")?.value === "," ? "," : ".";
  return { separator: decimal === "," ? ";" : ",", decimal };
}

const SEPARATORS: Record<CsvFormat["separator"], string> = { ",": "Comma (,)", ";": "Semicolon (;)" };
const DECIMALS: Record<CsvFormat["decimal"], string> = { ".": "Dot (1234.56)", ",": "Comma (1234,56)" };

/** Period export for the accountant: sales journal, expenses journal, tax
 *  summary and staff hours as CSV files, each saved where the owner chooses. */
export function AccountantExportDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [range] = useState(previousMonthRange);
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [format, setFormat] = useState(localeCsvFormat);
  const [busy, setBusy] = useState(false);

  const rangeValid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;

  const onDownload = async () => {
    setBusy(true);
    try {
      const data = await getAccountantExport(from, to);
      for (const file of accountantCsvFiles(data, { from, to }, format)) {
        downloadBlob(file.filename, new Blob([file.content], { type: "text/csv;charset=utf-8" }));
      }
      toast({
        title: t("Export ready"),
        description: `${data.salesRows.length} ${t("documents")}, ${data.expenseRows.length} ${t("orders")}`,
      });
    } catch (err) {
      toast({
        title: t("Couldn't build the export"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) onClose(); }}>
      <FormDialogShell
        title={t("Accountant export")}
        description={t("Sales journal, expenses journal, tax summary and staff hours as CSV files for your accountant's software. You choose where each file is saved; nothing is sent.")}
        contentClassName="sm:max-w-2xl"
      >
        <div>
          <FieldSection title={t("Period")}>
            <div className="grid gap-4 sm:grid-cols-2">
              {/* Typed dates: a period is quicker to key in than to pick twice from a calendar. */}
              <Field>
                <FieldLabel htmlFor="acc-from">
                  {t("From")} <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <Input id="acc-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-required="true" />
              </Field>
              <Field>
                <FieldLabel htmlFor="acc-to">
                  {t("To")} <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="acc-to"
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  aria-required="true"
                  aria-invalid={rangeValid ? undefined : true}
                  aria-describedby={rangeValid ? undefined : "acc-range-error"}
                />
                {rangeValid ? null : (
                  <FieldError id="acc-range-error">{t("The period must end on or after the day it starts.")}</FieldError>
                )}
              </Field>
            </div>
          </FieldSection>

          {/* Pre-set from this computer's number format, so most people never touch it. */}
          <FieldSection title={t("CSV format")}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>{t("Column separator")}</FieldLabel>
                <Select
                  value={format.separator}
                  onValueChange={(separator) => setFormat((f) => ({ ...f, separator: separator as CsvFormat["separator"] }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(SEPARATORS) as Array<CsvFormat["separator"]>).map((value) => (
                      <SelectItem key={value} value={value}>{t(SEPARATORS[value])}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel>{t("Decimal mark")}</FieldLabel>
                <Select
                  value={format.decimal}
                  onValueChange={(decimal) => setFormat((f) => ({ ...f, decimal: decimal as CsvFormat["decimal"] }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(DECIMALS) as Array<CsvFormat["decimal"]>).map((value) => (
                      <SelectItem key={value} value={value}>{t(DECIMALS[value])}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FieldSection>
        </div>
        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            <X />
            {t("Close")}
          </Button>
          <Button type="button" onClick={onDownload} loading={busy} disabled={!rangeValid}>
            <Download />
            {t("Download CSVs")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
