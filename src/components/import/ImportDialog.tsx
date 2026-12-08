import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldError, FieldHint, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { ArrowLeftIcon, ArrowRightIcon, EyeIcon, UploadIcon, XIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SectionHeader } from "@/components/ui/section-header";
import { StepProgress } from "@/components/ui/steps";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { IMPORT_LIMITS, readImportFile, type ImportTable } from "@/lib/import-file";
import type { OperationModuleId } from "@/lib/operation-modules";
import {
  CUSTOMER_IMPORT_FIELDS,
  importCatalogItems,
  importCustomers,
  importOpeningStock,
  importSuppliers,
  previewCatalogImport,
  previewCustomerImport,
  previewOpeningStockImport,
  previewSupplierImport,
  type ImportRowError,
  type ImportPreview,
  type ImportRequest,
  type ImportResult,
} from "@/lib/storage";
import { customerSchema, inventorySupplierProfileSchema, validationIssues } from "@/lib/validation";

type ImportField = { field: string; label: string; required?: boolean };

/** One kind of record the wizard imports. Labels and texts are translation keys. */
export interface ImportKind {
  module: OperationModuleId;
  title: string;
  intro: string;
  fields: readonly ImportField[];
  /** The previewed records' columns: a record key and its label. */
  previewColumns: ReadonlyArray<{ key: string; label: string }>;
  toImport: string;
  imported: string;
  added: string;
  failed: string;
  preview: (request: ImportRequest) => Promise<ImportPreview>;
  run: (request: ImportRequest) => Promise<ImportResult>;
  /** The kind's form checks (src/lib/validation.ts) on the rows the local service previewed. */
  formErrors?: (preview: ImportPreview) => ImportRowError[];
  /** Catalog items: without a type column, the owner picks one type for the whole file. */
  typeChoice?: boolean;
}

export const CUSTOMER_IMPORT: ImportKind = {
  module: "customers",
  title: "Import customers",
  intro: "Match each customer field to a column of your file, or leave it out.",
  fields: CUSTOMER_IMPORT_FIELDS,
  previewColumns: ["fullName", "companyName", "email", "phone", "city", "country"].map((key) => ({
    key,
    label: CUSTOMER_IMPORT_FIELDS.find((f) => f.field === key)!.label,
  })),
  toImport: "Customers to import: {{count}}",
  imported: "Customers imported",
  added: "Customers added: {{count}}. You can undo the import from History.",
  failed: "Couldn't import customers",
  preview: previewCustomerImport,
  run: importCustomers,
  formErrors: ({ records }) =>
    records.flatMap(({ row, ...c }) =>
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
    ),
};

const SUPPLIER_FIELDS = [
  { field: "name", label: "Name", required: true },
  { field: "legalName", label: "Legal Name" },
  { field: "taxId", label: "Tax ID" },
  { field: "taxOffice", label: "Tax Office" },
  { field: "email", label: "Email" },
  { field: "phone", label: "Phone" },
  { field: "mobile", label: "Mobile" },
  { field: "website", label: "Website" },
  { field: "address", label: "Address" },
  { field: "city", label: "City" },
  { field: "postalCode", label: "Postal Code" },
  { field: "country", label: "Country" },
  { field: "notes", label: "Notes" },
] as const;

export const SUPPLIER_IMPORT: ImportKind = {
  module: "suppliers-orders",
  title: "Import suppliers",
  intro: "Match each supplier field to a column of your file, or leave it out.",
  fields: SUPPLIER_FIELDS,
  previewColumns: [
    { key: "name", label: "Name" },
    { key: "email", label: "Email" },
    { key: "phone", label: "Phone" },
    { key: "city", label: "City" },
    { key: "country", label: "Country" },
  ],
  toImport: "Suppliers to import: {{count}}",
  imported: "Suppliers imported",
  added: "Suppliers added: {{count}}. You can undo the import from History.",
  failed: "Couldn't import suppliers",
  preview: previewSupplierImport,
  run: importSuppliers,
  // The supplier form's checks, on the fields the file fills (payment and currency take the form's defaults on save).
  formErrors: ({ records }) =>
    records.flatMap(({ row, ...s }) => {
      const text = (key: string) => (s[key] as string | undefined) || undefined;
      return validationIssues(inventorySupplierProfileSchema, {
        ...Object.fromEntries(SUPPLIER_FIELDS.map(({ field }) => [field, text(field)])),
        name: text("name") ?? "",
        supplierType: "wholesaler",
        paymentTerms: "net_30",
        paymentMethod: "bank_transfer",
        currency: "",
        contacts: [],
      })
        .filter(({ field }) => SUPPLIER_FIELDS.some((f) => f.field === field))
        .map(({ field, message }) => ({ row, field, message }));
    }),
};

export const CATALOG_IMPORT: ImportKind = {
  module: "products-services",
  title: "Import catalog items",
  intro: "Match each catalog field to a column of your file, or leave it out.",
  fields: [
    { field: "name", label: "Name", required: true },
    { field: "itemType", label: "Item type" },
    { field: "categoryCode", label: "Classification code" },
    { field: "defaultPrice", label: "Price" },
    { field: "vatRate", label: "VAT rate" },
    { field: "unit", label: "Unit" },
    { field: "location", label: "Location" },
    { field: "notes", label: "Notes" },
  ],
  previewColumns: [
    { key: "name", label: "Name" },
    { key: "itemType", label: "Item type" },
    { key: "categoryCode", label: "Classification code" },
    { key: "defaultPrice", label: "Price" },
    { key: "locationName", label: "Location" },
  ],
  toImport: "Catalog items to import: {{count}}",
  imported: "Catalog items imported",
  added: "Catalog items added: {{count}}. You can undo the import from History.",
  failed: "Couldn't import catalog items",
  preview: previewCatalogImport,
  run: importCatalogItems,
  typeChoice: true,
};

export const OPENING_STOCK_IMPORT: ImportKind = {
  module: "inventory",
  title: "Import opening stock",
  intro:
    "Match each field to a column of your file, or leave it out. Items are found by SKU at their location, and an item the file names that doesn't exist yet is created.",
  fields: [
    { field: "sku", label: "SKU", required: true },
    { field: "name", label: "Name" },
    { field: "quantity", label: "Quantity", required: true },
    { field: "costPrice", label: "Cost Price" },
    { field: "unit", label: "Unit" },
    { field: "location", label: "Location" },
  ],
  previewColumns: [
    { key: "sku", label: "SKU" },
    { key: "name", label: "Name" },
    { key: "quantity", label: "Quantity" },
    { key: "locationName", label: "Location" },
  ],
  toImport: "Stock levels to import: {{count}}",
  imported: "Opening stock imported",
  added: "Stock levels recorded: {{count}}. You can undo the import from History.",
  failed: "Couldn't import opening stock",
  preview: previewOpeningStockImport,
  run: importOpeningStock,
};

const NOT_IMPORTED = "none";
const ITEM_TYPES = { product: "Product", service: "Service" } as const;

const columnLabel = (name: string, index: number) => name.trim() || t("Column {{number}}").replace("{{number}}", String(index + 1));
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
      : key === "itemType" && (value === "product" || value === "service")
        ? t(ITEM_TYPES[value])
        : String(value);

const STEP_NAMES = ["Choose the file", "Match the columns", "Review and import"] as const;

/**
 * Imports one kind of record from a CSV or Excel file, in three steps: choose
 * the file, match its columns to the kind's fields, then review the rows with
 * their problems and import every row or none. Nothing is written before Import.
 */
export function ImportDialog({ kind, open, onClose }: { kind: ImportKind; open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [file, setFile] = useState<{ name: string; table: ImportTable } | null>(null);
  const [mapping, setMapping] = useState<ImportRequest["mapping"]>({});
  const [itemType, setItemType] = useState<ImportRequest["itemType"]>();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  // A step is checked when it is left: what it still needs is then said under the field.
  const [checked, setChecked] = useState(false);

  const askType = kind.typeChoice === true && mapping.itemType == null;
  const missingFields = kind.fields.filter(({ field, required }) => required && mapping[field] == null);
  const missingType = askType && !itemType;
  const request = (): ImportRequest => ({
    rows: file!.table.rows,
    mapping,
    fileName: file!.name,
    ...(askType ? { itemType } : {}),
  });
  const fieldLabel = (field: string | null) => {
    const known = kind.fields.find((f) => f.field === field);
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
      setMapping(guessMapping(kind.fields, table.columns));
      // A file that reads is this step's whole answer: go on to its columns.
      goTo(2);
    } catch (error) {
      setFile(null);
      toast({
        title: t("Couldn't read the file"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    }
  };

  const leaveFileStep = () => {
    if (file) return goTo(2);
    setChecked(true);
    document.getElementById("import-file")?.focus();
  };

  const showPreview = async () => {
    if (missingFields.length > 0 || missingType) {
      setChecked(true);
      document.getElementById(missingFields.length > 0 ? `import-${missingFields[0].field}` : "import-type-choice")?.focus();
      return;
    }
    setBusy(true);
    try {
      const result = await kind.preview(request());
      const errors = [...result.errors, ...(kind.formErrors?.(result) ?? [])].sort((a, b) => a.row - b.row);
      const failing = new Set(errors.map((e) => e.row));
      setPreview({ records: result.records.filter((r) => !failing.has(r.row)), errors });
      goTo(3);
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
      const { imported } = await kind.run(request());
      toast({ title: t(kind.imported), description: t(kind.added).replace("{{count}}", String(imported)), actions: [toastLinks.history()] });
      close();
    } catch (error) {
      const failed = (error as { details?: { errors?: ImportRowError[] } }).details?.errors;
      if (failed?.length) setPreview((current) => ({ records: current?.records ?? [], errors: failed }));
      toast({
        title: t(kind.failed),
        description: failed?.length
          ? t("Nothing was imported. Fix the rows listed and try again.")
          : t("Something went wrong while importing. Nothing was imported."),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  // Back keeps what was chosen: the file and its matched columns stay as they were.
  const back = (
    <Button
      variant="transparent"
      className="mr-auto px-0 text-muted-foreground hover:text-foreground"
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
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <FormDialogShell title={t(kind.title)} description={t(STEP_NAMES[step - 1])} contentClassName="sm:max-w-3xl" sensitive>
        <div className="space-y-4">
          <StepProgress step={step} total={3} />

          {step === 1 ? (
            <Field>
              <FieldLabel htmlFor="import-file">{t("File")}</FieldLabel>
              <Input
                id="import-file"
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(event) => void chooseFile(event.target.files?.[0])}
                aria-invalid={checked && !file ? true : undefined}
                aria-describedby={checked && !file ? "import-file-error import-file-hint" : "import-file-hint"}
              />
              {checked && !file ? <FieldError id="import-file-error">{t("Choose a file to continue.")}</FieldError> : null}
              {file ? (
                <p className="text-control text-foreground">
                  {t("Chosen: {{name}}. Choose another file to replace it.").replace("{{name}}", file.name)}
                </p>
              ) : null}
              <FieldHint id="import-file-hint">
                {t(
                  "Choose a CSV file (UTF-8, separated by commas or semicolons) or an Excel workbook (.xlsx) of up to {{size}} MB and {{rows}} rows. Its first row must name the columns.",
                )
                  .replace("{{size}}", formatNumber(IMPORT_LIMITS.bytes / 1024 / 1024))
                  .replace("{{rows}}", formatNumber(IMPORT_LIMITS.rows))}
              </FieldHint>
            </Field>
          ) : null}

          {step === 2 && file ? (
            <>
              <p className="text-sm text-muted-foreground">{t(kind.intro)}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                {kind.fields.map(({ field, label, required }) => {
                  const missing = checked && required === true && mapping[field] == null;
                  return (
                    <Field key={field}>
                      <FieldLabel htmlFor={`import-${field}`}>
                        {t(label)} {required ? <span className="kleaf-dialog-required">*</span> : null}
                      </FieldLabel>
                      <Select
                        value={mapping[field] == null ? NOT_IMPORTED : String(mapping[field])}
                        onValueChange={(value) =>
                          setMapping((current) => ({ ...current, [field]: value === NOT_IMPORTED ? undefined : Number(value) }))
                        }
                      >
                        <SelectTrigger
                          id={`import-${field}`}
                          aria-required={required ? "true" : undefined}
                          aria-invalid={missing ? true : undefined}
                          aria-describedby={missing ? `import-${field}-error` : undefined}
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
                      {missing ? <FieldError id={`import-${field}-error`}>{t("Choose a column.")}</FieldError> : null}
                    </Field>
                  );
                })}
                {askType ? (
                  <Field>
                    <FieldLabel htmlFor="import-type-choice">
                      {t("Type of every item")} <span className="kleaf-dialog-required">*</span>
                    </FieldLabel>
                    <Select value={itemType ?? ""} onValueChange={(value) => setItemType(value as ImportRequest["itemType"])}>
                      <SelectTrigger
                        id="import-type-choice"
                        aria-required="true"
                        aria-invalid={checked && missingType ? true : undefined}
                        aria-describedby={checked && missingType ? "import-type-choice-error" : undefined}
                      >
                        <SelectValue placeholder={t("Choose product or service")} />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(ITEM_TYPES).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {t(label)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {checked && missingType ? (
                      <FieldError id="import-type-choice-error">{t("Choose product or service")}</FieldError>
                    ) : null}
                  </Field>
                ) : null}
              </div>
            </>
          ) : null}

          {step === 3 && preview ? (
            <>
              <p className="text-sm font-medium text-foreground">{t(kind.toImport).replace("{{count}}", String(preview.records.length))}</p>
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
                        {kind.previewColumns.map(({ key, label }) => (
                          <TableHead key={key}>{t(label)}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {preview.records.map((record) => (
                        <TableRow key={record.row}>
                          <TableCell className="font-mono tabular-nums">{record.row}</TableCell>
                          {kind.previewColumns.map(({ key }) => (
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
            <Button onClick={leaveFileStep}>
              <ArrowRightIcon />
              {t("Continue")}
            </Button>
          ) : step === 2 ? (
            <Button onClick={() => void showPreview()} loading={busy}>
              <EyeIcon />
              {t("Preview")}
            </Button>
          ) : (
            <Button onClick={() => void runImport()} loading={busy} disabled={!preview || preview.errors.length > 0 || preview.records.length === 0}>
              <UploadIcon />
              {t("Import")}
            </Button>
          )}
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
