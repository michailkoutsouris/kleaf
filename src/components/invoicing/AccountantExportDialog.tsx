import { useState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel, FieldRow, FieldSection } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DownloadIcon, XIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/lib/toast";
import { accountantCsvFiles } from "@/lib/accountant-export";
import { getAccountantExport } from "@/lib/accountant-storage";
import { type CsvFormat } from "@/lib/csv-export";
import { downloadBlob } from "@/lib/download";
import { useBusiness } from "@/context/BusinessContext";
import { businessTodayDate, numberFormat, toDateValue } from "@/lib/formats";
import { t } from "@/lib/i18n";

/** First/last day of the PREVIOUS month in the business time zone — the range accountants usually want. */
function previousMonthRange(timeZone: string): { from: string; to: string } {
  const today = businessTodayDate(timeZone);
  const first = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const last = new Date(today.getFullYear(), today.getMonth(), 0);
  return { from: toDateValue(first), to: toDateValue(last) };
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
  const uid = useId();
  const { timeZone } = useBusiness();
  const [range] = useState(() => previousMonthRange(timeZone));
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
        description: t("Documents: {{documents}}, orders: {{orders}}", { documents: data.salesRows.length, orders: data.expenseRows.length }),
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
    <FormDialogShell open={open} onClose={onClose} showsMoney
      title={t("Accountant export")}
      description={t("Sales journal, expenses journal, tax summary and staff hours as CSV files for your accountant's software. You choose where each file is saved; nothing is sent.")}
      size="2xl"
    >
      <div>
        <FieldSection title={t("Period")}>
          <FieldRow>
            <DatePickerField
              id={`${uid}-acc-from`}
              label={t("From")}
              required
              value={from}
              onChange={setFrom}
              displayFormat={{ dateStyle: "medium" }}
            />
            <DatePickerField
              id={`${uid}-acc-to`}
              label={t("To")}
              required
              value={to}
              onChange={setTo}
              displayFormat={{ dateStyle: "medium" }}
              error={rangeValid ? undefined : t("The period must end on or after the day it starts.")}
            />
          </FieldRow>
        </FieldSection>

        {/* Pre-set from this computer's number format, so most people never touch it. */}
        <FieldSection title={t("CSV format")}>
          <FieldRow>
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
          </FieldRow>
        </FieldSection>
      </div>
      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          <XIcon />
          {t("Close")}
        </Button>
        <Button type="submit" onClick={onDownload} loading={busy} disabled={!rangeValid}>
          <DownloadIcon />
          {t("Download CSVs")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}
