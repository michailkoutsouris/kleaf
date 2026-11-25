import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { ArrowLeft, Eye, Loader2, Upload, X } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SectionHeader } from "@/components/ui/section-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { IMPORT_LIMITS, readImportFile, type ImportTable } from "@/lib/import-file";
import {
  CUSTOMER_IMPORT_FIELDS,
  importCustomers,
  previewCustomerImport,
  type CustomerImportField,
  type CustomerImportPreview,
  type CustomerImportRequest,
  type CustomerImportRowError,
} from "@/lib/storage";
import { customerSchema, validationIssues } from "@/lib/validation";

const NOT_IMPORTED = "none";
const PREVIEW_COLUMNS: CustomerImportField[] = ["fullName", "companyName", "email", "phone", "city", "country"];

const fieldLabel = (field: string | null) => {
  const known = CUSTOMER_IMPORT_FIELDS.find((f) => f.field === field);
  return known ? t(known.label) : (field ?? "—");
};
const columnLabel = (name: string, index: number) => name.trim() || t("Column {{number}}").replace("{{number}}", String(index + 1));
const comparable = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Each field whose name a column has (in English or the UI language) takes that column. */
function guessMapping(columns: string[]) {
  const mapping: CustomerImportRequest["mapping"] = {};
  for (const { field, label } of CUSTOMER_IMPORT_FIELDS) {
    const names = new Set([comparable(field), comparable(label), comparable(t(label))]);
    const index = columns.findIndex((column) => names.has(comparable(column)));
    if (index >= 0) mapping[field] = index;
  }
  return mapping;
}

/** The customer form's own checks (src/lib/validation.ts) on a row the local service previewed. */
const formErrors = ({ customers }: CustomerImportPreview): CustomerImportRowError[] =>
  customers.flatMap(({ row, ...c }) =>
    validationIssues(customerSchema, {
      customer_type: "individual",
      full_name: c.fullName ?? "",
      company_name: c.companyName || undefined,
      tax_id: c.taxId || undefined,
      tax_office: c.taxOffice || undefined,
      email: c.email || undefined,
      phone: c.phone || undefined,
      address: c.address || undefined,
      city: c.city || undefined,
      postal_code: c.postalCode || undefined,
      country: c.country ?? "",
      preferred_contact_method: "email",
      marketing_consent: false,
      notes: c.notes || undefined,
    }).map(({ field, message }) => ({ row, field: field.replace(/_(\w)/g, (_, c: string) => c.toUpperCase()), message })),
  );

/**
 * Imports customers from a CSV or Excel file: pick the file, match its
 * columns to customer fields, preview the rows with their problems, then
 * import every row or none. Nothing is written before Import.
 */
export function CustomerImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const [file, setFile] = useState<{ name: string; table: ImportTable } | null>(null);
  const [mapping, setMapping] = useState<CustomerImportRequest["mapping"]>({});
  const [preview, setPreview] = useState<{ customers: CustomerImportPreview["customers"]; errors: CustomerImportRowError[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const missingRequired = CUSTOMER_IMPORT_FIELDS.some(({ field, required }) => required && mapping[field] == null);
  const request = (): CustomerImportRequest => ({ rows: file!.table.rows, mapping, fileName: file!.name });

  const close = () => {
    setFile(null);
    setMapping({});
    setPreview(null);
    onClose();
  };

  const chooseFile = async (picked: File | undefined) => {
    if (!picked) return;
    setPreview(null);
    try {
      const table = await readImportFile(picked);
      setFile({ name: picked.name, table });
      setMapping(guessMapping(table.columns));
    } catch (error) {
      setFile(null);
      toast({
        title: t("Couldn't read the file"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    }
  };

  const showPreview = async () => {
    setBusy(true);
    try {
      const result = await previewCustomerImport(request());
      const errors = [...result.errors, ...formErrors(result)].sort((a, b) => a.row - b.row);
      const failing = new Set(errors.map((e) => e.row));
      setPreview({ customers: result.customers.filter((c) => !failing.has(c.row)), errors });
    } catch (error) {
      toast({
        title: t("Couldn't preview the import"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    setBusy(true);
    try {
      const { imported } = await importCustomers(request());
      toast({
        title: t("Customers imported"),
        description: t("Customers added: {{count}}. You can undo the import from History.").replace("{{count}}", String(imported)),
      });
      close();
    } catch (error) {
      const failed = (error as { details?: { errors?: CustomerImportRowError[] } }).details?.errors;
      if (failed?.length) setPreview((current) => ({ customers: current?.customers ?? [], errors: failed }));
      toast({
        title: t("Couldn't import customers"),
        description: failed?.length
          ? t("Nothing was imported. Fix the rows listed and try again.")
          : t("Something went wrong while importing. Nothing was imported."),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <FormDialogShell
        module="customers"
        title={t("Import customers")}
        description={t(
          "Choose a CSV file (UTF-8, separated by commas or semicolons) or an Excel workbook (.xlsx) of up to {{size}} MB and {{rows}} rows. Its first row must name the columns.",
        )
          .replace("{{size}}", String(IMPORT_LIMITS.bytes / 1024 / 1024))
          .replace("{{rows}}", formatNumber(IMPORT_LIMITS.rows))}
        contentClassName="sm:max-w-3xl"
      >
        {preview ? (
          <div className="space-y-4">
            <p className="text-sm text-foreground">
              {t("Customers to import: {{count}}").replace("{{count}}", String(preview.customers.length))}
            </p>
            {preview.errors.length > 0 ? (
              <div className="space-y-2">
                <SectionHeader title={t("Rows that can't be imported")} />
                <p className="text-sm text-muted-foreground">
                  {t("Fix these rows in your file and choose it again. Nothing is imported while a row has a problem.")}
                </p>
                <Table aria-label={t("Rows that can't be imported")}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("Row")}</TableHead>
                      <TableHead>{t("Field")}</TableHead>
                      <TableHead>{t("Reason")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.errors.map((error, index) => (
                      <TableRow key={index}>
                        <TableCell className="font-mono tabular-nums">{error.row}</TableCell>
                        <TableCell>{fieldLabel(error.field)}</TableCell>
                        <TableCell>{t(error.message)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
            {preview.customers.length > 0 ? (
              <div className="max-h-80 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("Row")}</TableHead>
                      {PREVIEW_COLUMNS.map((field) => (
                        <TableHead key={field}>{fieldLabel(field)}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.customers.map((customer) => (
                      <TableRow key={customer.row}>
                        <TableCell className="font-mono tabular-nums">{customer.row}</TableCell>
                        {PREVIEW_COLUMNS.map((field) => (
                          <TableCell key={field}>{customer[field] ?? ""}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            <Field>
              <FieldLabel htmlFor="customer-import-file">{t("File")}</FieldLabel>
              <Input
                id="customer-import-file"
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(event) => void chooseFile(event.target.files?.[0])}
              />
            </Field>
            {file ? (
              <>
                <p className="text-sm text-muted-foreground">
                  {t("Match each customer field to a column of your file, or leave it out.")}
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {CUSTOMER_IMPORT_FIELDS.map(({ field, label, required }) => (
                    <Field key={field}>
                      <FieldLabel htmlFor={`customer-import-${field}`}>
                        {t(label)} {required ? <span className="korvin-dialog-required">*</span> : null}
                      </FieldLabel>
                      <Select
                        value={mapping[field] == null ? NOT_IMPORTED : String(mapping[field])}
                        onValueChange={(value) =>
                          setMapping((current) => ({ ...current, [field]: value === NOT_IMPORTED ? undefined : Number(value) }))
                        }
                      >
                        <SelectTrigger id={`customer-import-${field}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NOT_IMPORTED}>{t("Not imported")}</SelectItem>
                          {file.table.columns.map((column, index) => (
                            <SelectItem key={index} value={String(index)}>
                              {columnLabel(column, index)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  ))}
                </div>
                {missingRequired ? (
                  <p className="text-sm text-muted-foreground">{t("Choose a column for every field marked *.")}</p>
                ) : null}
              </>
            ) : null}
          </div>
        )}

        <FormDialogFooter>
          {preview ? (
            <Button variant="outline" onClick={() => setPreview(null)} disabled={busy}>
              <ArrowLeft className="h-4 w-4" />
              {t("Back")}
            </Button>
          ) : (
            <Button variant="outline" onClick={close} disabled={busy}>
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
          )}
          {preview ? (
            <Button
              onClick={() => void runImport()}
              disabled={busy || preview.errors.length > 0 || preview.customers.length === 0}
            >
              {busy ? <Loader2 className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
              {busy ? t("Importing…") : t("Import")}
            </Button>
          ) : (
            <Button onClick={() => void showPreview()} disabled={busy || !file || missingRequired}>
              {busy ? <Loader2 className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              {t("Preview")}
            </Button>
          )}
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
