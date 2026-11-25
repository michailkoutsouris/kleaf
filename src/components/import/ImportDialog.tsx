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
  type CustomerImportRowError as ImportRowError,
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
  preview: async (request) => {
    const { customers, errors } = await previewCustomerImport(request);
    return { records: customers, errors };
  },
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

/**
 * Imports one kind of record from a CSV or Excel file: pick the file, match
 * its columns to the kind's fields, preview the rows with their problems,
 * then import every row or none. Nothing is written before Import.
 */
export function ImportDialog({ kind, open, onClose }: { kind: ImportKind; open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const [file, setFile] = useState<{ name: string; table: ImportTable } | null>(null);
  const [mapping, setMapping] = useState<ImportRequest["mapping"]>({});
  const [itemType, setItemType] = useState<ImportRequest["itemType"]>();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);

  const askType = kind.typeChoice === true && mapping.itemType == null;
  const missingRequired = kind.fields.some(({ field, required }) => required && mapping[field] == null) || (askType && !itemType);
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

  const close = () => {
    setFile(null);
    setMapping({});
    setItemType(undefined);
    setPreview(null);
    onClose();
  };

  const chooseFile = async (picked: File | undefined) => {
    if (!picked) return;
    setPreview(null);
    try {
      const table = await readImportFile(picked);
      setFile({ name: picked.name, table });
      setMapping(guessMapping(kind.fields, table.columns));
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
      const result = await kind.preview(request());
      const errors = [...result.errors, ...(kind.formErrors?.(result) ?? [])].sort((a, b) => a.row - b.row);
      const failing = new Set(errors.map((e) => e.row));
      setPreview({ records: result.records.filter((r) => !failing.has(r.row)), errors });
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
      toast({ title: t(kind.imported), description: t(kind.added).replace("{{count}}", String(imported)) });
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

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <FormDialogShell
        module={kind.module}
        title={t(kind.title)}
        description={t(
          "Choose a CSV file (UTF-8, separated by commas or semicolons) or an Excel workbook (.xlsx) of up to {{size}} MB and {{rows}} rows. Its first row must name the columns.",
        )
          .replace("{{size}}", formatNumber(IMPORT_LIMITS.bytes / 1024 / 1024))
          .replace("{{rows}}", formatNumber(IMPORT_LIMITS.rows))}
        contentClassName="sm:max-w-3xl"
      >
        {preview ? (
          <div className="space-y-4">
            <p className="text-sm text-foreground">{t(kind.toImport).replace("{{count}}", String(preview.records.length))}</p>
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
            {preview.records.length > 0 ? (
              <div className="max-h-80 overflow-auto">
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
          </div>
        ) : (
          <div className="space-y-4">
            <Field>
              <FieldLabel htmlFor="import-file">{t("File")}</FieldLabel>
              <Input
                id="import-file"
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(event) => void chooseFile(event.target.files?.[0])}
              />
            </Field>
            {file ? (
              <>
                <p className="text-sm text-muted-foreground">{t(kind.intro)}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {kind.fields.map(({ field, label, required }) => (
                    <Field key={field}>
                      <FieldLabel htmlFor={`import-${field}`}>
                        {t(label)} {required ? <span className="korvin-dialog-required">*</span> : null}
                      </FieldLabel>
                      <Select
                        value={mapping[field] == null ? NOT_IMPORTED : String(mapping[field])}
                        onValueChange={(value) =>
                          setMapping((current) => ({ ...current, [field]: value === NOT_IMPORTED ? undefined : Number(value) }))
                        }
                      >
                        <SelectTrigger id={`import-${field}`}>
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
                  {askType ? (
                    <Field>
                      <FieldLabel htmlFor="import-type-choice">
                        {t("Type of every item")} <span className="korvin-dialog-required">*</span>
                      </FieldLabel>
                      <Select value={itemType ?? ""} onValueChange={(value) => setItemType(value as ImportRequest["itemType"])}>
                        <SelectTrigger id="import-type-choice">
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
                    </Field>
                  ) : null}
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
            <Button onClick={() => void runImport()} disabled={busy || preview.errors.length > 0 || preview.records.length === 0}>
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
