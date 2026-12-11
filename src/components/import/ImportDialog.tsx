import { useState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldHint, FieldLabel, FieldRow, useFieldRegistry } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { ArrowLeftIcon, ArrowRightIcon, EyeIcon, UploadIcon, XIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SectionHeader } from "@/components/ui/section-header";
import { StepProgress } from "@/components/ui/steps";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { IMPORT_LIMITS, readImportFile, type ImportTable } from "@/lib/import-file";
import { formErrors, previewImport, runImport, type ImportDefinition, type ImportField, type ImportPreview, type ImportRequest, type ImportRowError } from "@/lib/import-storage";
import { useBusiness } from "@/context/BusinessContext";
import { errorText, errorToast } from "@/lib/errors";
import { CATALOG_ITEM_TYPE } from "@/features/products-services/catalog-ui";

const NOT_IMPORTED = "none";
// A whole file is all products or all services; bundles are built in the app.
const ITEM_TYPE_CHOICES = CATALOG_ITEM_TYPE.options().filter(({ value }) => value !== "bundle");

const columnLabel = (name: string, index: number) => name.trim() || t("Column {{number}}", { number: index + 1 });
const comparable = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Each field whose name a column has (in English or the UI language) takes that column. */
function guessMapping(fields: readonly ImportField[], columns: string[]) {
  const mapping: ImportRequest["mapping"] = {};
  for (const { field, label } of fields) {
    const names = new Set([comparable(field), comparable(label), comparable(t(label))]);
    const index = columns.findIndex((column) => names.has(comparable(column)));
    if (index >= 0) mapping[field] = index;
  }
  return mapping;
}

const cellText = (key: string, value: unknown) =>
  value == null
    ? ""
    : typeof value === "number"
      ? formatNumber(value)
      : key === "itemType"
        ? CATALOG_ITEM_TYPE.label(String(value))
        : String(value);

const STEP_NAMES = ["Choose the file", "Match the columns", "Review and import"] as const;

/**
 * Imports one kind of record from a CSV or Excel file, in three steps: choose
 * the file, match its columns to the definition's fields, then review the rows with
 * their problems and import every row or none. Nothing is written before Import.
 */
export function ImportDialog({ definition, open, onClose }: { definition: ImportDefinition; open: boolean; onClose: () => void }) {
  const uid = useId();
  const business = useBusiness();
  const fields = useFieldRegistry();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [file, setFile] = useState<{ name: string; table: ImportTable } | null>(null);
  const [mapping, setMapping] = useState<ImportRequest["mapping"]>({});
  const [itemType, setItemType] = useState<ImportRequest["itemType"]>();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  // A step is checked when it is left: what it still needs is then said under the field.
  const [checked, setChecked] = useState(false);

  const askType = definition.typeChoice === true && mapping.itemType == null;
  const missingFields = definition.fields.filter(({ field, required }) => required && mapping[field] == null);
  const missingType = askType && !itemType;
  const request = (): ImportRequest => ({
    rows: file!.table.rows,
    mapping,
    fileName: file!.name,
    ...(askType ? { itemType } : {}),
  });
  const fieldLabel = (field: string | null) => {
    const known = definition.fields.find((f) => f.field === field);
    return known ? t(known.label) : (field ?? "—");
  };

  const goTo = (next: 1 | 2 | 3) => {
    setChecked(false);
    setStep(next);
  };

  const close = () => {
    setFile(null);
    setMapping({});
    setItemType(undefined);
    setPreview(null);
    goTo(1);
    onClose();
  };

  const chooseFile = async (picked: File | undefined) => {
    if (!picked) return;
    setPreview(null);
    try {
      const table = await readImportFile(picked);
      setFile({ name: picked.name, table });
      setMapping(guessMapping(definition.fields, table.columns));
      // A file that reads is this step's whole answer: go on to its columns.
      goTo(2);
    } catch (error) {
      setFile(null);
      errorToast(t("Couldn't read the file"), error);
    }
  };

  const leaveFileStep = () => {
    if (file) return goTo(2);
    setChecked(true);
    fields.focus("import-file");
  };

  const showPreview = async () => {
    if (missingFields.length > 0 || missingType) {
      setChecked(true);
      fields.focus(missingFields.length > 0 ? `import-${missingFields[0].field}` : "import-type-choice");
      return;
    }
    setBusy(true);
    try {
      const result = await previewImport(definition, request());
      const errors = [...result.errors, ...formErrors(definition, result, business.countryAlpha2)].sort((a, b) => a.row - b.row);
      const failing = new Set(errors.map((e) => e.row));
      setPreview({ records: result.records.filter((r) => !failing.has(r.row)), errors });
      goTo(3);
    } catch (error) {
      errorToast(t("Couldn't preview the import"), error);
    } finally {
      setBusy(false);
    }
  };

  const importRows = async () => {
    setBusy(true);
    try {
      const { imported } = await runImport(definition, request());
      toast({ title: t(definition.imported), description: t(definition.added, { count: imported }), actions: [toastLinks.history()] });
      close();
    } catch (error) {
      const failed = (error as { details?: { errors?: ImportRowError[] } }).details?.errors;
      if (failed?.length) setPreview((current) => ({ records: current?.records ?? [], errors: failed }));
      toast({
        title: t(definition.failed),
        description: failed?.length
          ? t("Nothing was imported. Fix the rows listed and try again.")
          : errorText(error, "Something went wrong while importing. Nothing was imported."),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  // Back keeps what was chosen: the file and its matched columns stay as they were.
  const back = (
    <Button
      variant="quiet"
      className="mr-auto px-0"
      onClick={() => {
        if (step === 3) setPreview(null);
        goTo(step === 3 ? 2 : 1);
      }}
      disabled={busy}
    >
      <ArrowLeftIcon />
      {t("Back")}
    </Button>
  );

  return (
    <FormDialogShell fields={fields} open={open} onClose={close} title={t(definition.title)} description={t(STEP_NAMES[step - 1])} size="3xl" showsMoney>
      <div className="space-y-4">
        <StepProgress step={step} total={3} />

        {step === 1 ? (
          <Field name="import-file">
            <FieldLabel htmlFor={`${uid}-import-file`}>{t("File")}</FieldLabel>
            <Input
              id={`${uid}-import-file`}
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(event) => void chooseFile(event.target.files?.[0])}
              aria-invalid={checked && !file ? true : undefined}
              aria-describedby={checked && !file ? "import-file-error import-file-hint" : `${uid}-import-file-hint`}
            />
            {checked && !file ? <FieldError id={`${uid}-import-file-error`}>{t("Choose a file to continue.")}</FieldError> : null}
            {file ? (
              <p className="text-control text-foreground">
                {t("Chosen: {{name}}. Choose another file to replace it.", { name: file.name })}
              </p>
            ) : null}
            <FieldHint id={`${uid}-import-file-hint`}>
              {t(
                "Choose a CSV file (UTF-8, separated by commas or semicolons) or an Excel workbook (.xlsx) of up to {{size}} MB and {{rows}} rows. Its first row must name the columns.", { size: formatNumber(IMPORT_LIMITS.bytes / 1024 / 1024), rows: formatNumber(IMPORT_LIMITS.rows) })}
            </FieldHint>
          </Field>
        ) : null}

        {step === 2 && file ? (
          <>
            <p className="text-sm text-muted-foreground">{t(definition.intro)}</p>
            <FieldRow>
              {definition.fields.map(({ field, label, required }) => {
                const missing = checked && required === true && mapping[field] == null;
                return (
                  <Field key={field} name={`import-${field}`}>
                    <FieldLabel htmlFor={`${uid}-import-${field}`} required={required === true}>
                      {t(label)}
                    </FieldLabel>
                    <Select
                      value={mapping[field] == null ? NOT_IMPORTED : String(mapping[field])}
                      onValueChange={(value) =>
                        setMapping((current) => ({ ...current, [field]: value === NOT_IMPORTED ? undefined : Number(value) }))
                      }
                    >
                      <SelectTrigger
                        id={`${uid}-import-${field}`}
                        aria-required={required ? "true" : undefined}
                        aria-invalid={missing ? true : undefined}
                        aria-describedby={missing ? `${uid}-import-${field}-error` : undefined}
                      >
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
                    {missing ? <FieldError id={`${uid}-import-${field}-error`}>{t("Choose a column.")}</FieldError> : null}
                  </Field>
                );
              })}
              {askType ? (
                <Field name="import-type-choice">
                  <FieldLabel htmlFor={`${uid}-import-type-choice`} required>
                    {t("Type of every item")}
                  </FieldLabel>
                  <Select value={itemType ?? ""} onValueChange={(value) => setItemType(value as ImportRequest["itemType"])}>
                    <SelectTrigger
                      id={`${uid}-import-type-choice`}
                      aria-required="true"
                      aria-invalid={checked && missingType ? true : undefined}
                      aria-describedby={checked && missingType ? `${uid}-import-type-choice-error` : undefined}
                    >
                      <SelectValue placeholder={t("Choose product or service")} />
                    </SelectTrigger>
                    <SelectContent>
                      {ITEM_TYPE_CHOICES.map(({ value, label }) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {checked && missingType ? (
                    <FieldError id={`${uid}-import-type-choice-error`}>{t("Choose product or service")}</FieldError>
                  ) : null}
                </Field>
              ) : null}
            </FieldRow>
          </>
        ) : null}

        {step === 3 && preview ? (
          <>
            <p className="text-sm font-medium text-foreground">{t(definition.toImport, { count: preview.records.length })}</p>
            {preview.errors.length > 0 ? (
              <div className="space-y-2">
                <SectionHeader
                  className="px-[var(--radius-md)]"
                  title={t("Rows that can't be imported")}
                  description={t("Fix these rows in your file and choose it again. Nothing is imported while a row has a problem.")}
                />
                <div className="kleaf-inset-list max-h-60 overflow-auto">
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
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("Nothing is saved until you choose Import. You can undo an import from History.")}
              </p>
            )}
            {preview.records.length > 0 ? (
              <div className="kleaf-inset-list max-h-80 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("Row")}</TableHead>
                      {definition.previewColumns.map(({ key, label }) => (
                        <TableHead key={key}>{t(label)}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.records.map((record) => (
                      <TableRow key={record.row}>
                        <TableCell className="font-mono tabular-nums">{record.row}</TableCell>
                        {definition.previewColumns.map(({ key }) => (
                          <TableCell key={key}>{cellText(key, record[key])}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <FormDialogFooter>
        {step > 1 ? back : null}
        <Button variant="outline" onClick={close} disabled={busy}>
          <XIcon />
          {t("Cancel")}
        </Button>
        {step === 1 ? (
          <Button type="submit" onClick={leaveFileStep}>
            <ArrowRightIcon />
            {t("Continue")}
          </Button>
        ) : step === 2 ? (
          <Button type="submit" onClick={() => void showPreview()} loading={busy}>
            <EyeIcon />
            {t("Preview")}
          </Button>
        ) : (
          <Button type="submit" onClick={() => void importRows()} loading={busy} disabled={!preview || preview.errors.length > 0 || preview.records.length === 0}>
            <UploadIcon />
            {t("Import")}
          </Button>
        )}
      </FormDialogFooter>
    </FormDialogShell>
  );
}
