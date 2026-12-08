import { useEffect, useMemo, useRef, useState } from "react";
import {
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { CaretDownIcon, PlusIcon, ArrowClockwiseIcon, FloppyDiskIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import { DataTableErrorState } from "@/components/ui/data-table-state";
import { DataTableAmountText, DataTableDateText, DataTablePrimaryText } from "@/components/ui/data-table-content";
import "@/components/ui/data-table/types";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  deleteRecurringExpense,
  generateRecurringExpenseBill,
  saveRecurringExpense,
  type RecurringExpenseRecord,
  type Supplier as CoreSupplier,
} from "@/lib/storage";
import { businessToday, formatDate } from "@/lib/formats";

const NO_SUPPLIER = "none";

type Cadence = RecurringExpenseRecord["cadence"];
const CADENCES: Cadence[] = ["weekly", "monthly", "quarterly", "yearly"];
const cadenceLabel = (c: Cadence) =>
  ({
    weekly: t("Weekly"),
    monthly: t("Monthly"),
    quarterly: t("Quarterly"),
    yearly: t("Yearly"),
  })[c];

interface RecurringExpensesPanelProps {
  suppliers?: CoreSupplier[];
}

export default function RecurringExpensesPanel({
  suppliers = [],
}: RecurringExpensesPanelProps) {
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringExpenseRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, error, refetch } = useRpcQuery<RecurringExpenseRecord[]>(
    api.recurringExpenses.listRecurringExpenses,
    {},
  );
  const loadFailed = Boolean(error) && data === undefined;
  const expenses = useMemo(() => data ?? [], [data]);
  const today = businessToday();
  const [sectionOpen, setSectionOpen] = useState(false);
  // Opens when any is due, so the due ones show (or when the list failed to load,
  // so the retry shows); posting the last one leaves it open.
  const anyDue = expenses.some((e) => e.nextDueDate <= today);
  useEffect(() => {
    if (anyDue || loadFailed) setSectionOpen(true);
  }, [anyDue, loadFailed]);

  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [cadence, setCadence] = useState<Cadence>("monthly");
  const [nextDueDate, setNextDueDate] = useState("");
  const [supplierId, setSupplierId] = useState<string>(NO_SUPPLIER);
  const [saving, setSaving] = useState(false);
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<{ name?: string; date?: string }>({});
  const formRef = useRef<HTMLDivElement>(null);
  const [deleting, setDeleting] = useState<RecurringExpenseRecord | null>(null);

  const openCreate = () => {
    setEditing(null);
    setErrors({});
    setName("");
    setAmount("");
    setCadence("monthly");
    setNextDueDate(businessToday());
    setSupplierId(NO_SUPPLIER);
    setDialogOpen(true);
  };
  const openEdit = (e: RecurringExpenseRecord) => {
    setEditing(e);
    setErrors({});
    setName(e.name);
    setAmount(String(e.amount));
    setCadence(e.cadence);
    setNextDueDate(e.nextDueDate);
    setSupplierId(e.supplierId ?? NO_SUPPLIER);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const refused = {
      name: name.trim() ? undefined : t("Name is required"),
      date: nextDueDate ? undefined : t("Next due date is required"),
    };
    setErrors(refused);
    if (refused.name || refused.date) {
      formRef.current?.querySelector<HTMLElement>(refused.name ? "#recurring-name" : "#recurring-due button")?.focus();
      return;
    }
    setSaving(true);
    try {
      await saveRecurringExpense({
        id: editing?.id,
        name: name.trim(),
        amount: Math.max(0, Number(amount) || 0),
        cadence,
        nextDueDate,
        supplierId: supplierId === NO_SUPPLIER ? null : supplierId,
      });
      toast({
        title: t("Changes saved"),
        description: t("The recurring expense was saved."),
        actions: [toastLinks.expenses()],
      });
      setDialogOpen(false);
    } catch (error) {
      console.error("Error saving recurring expense:", error);
      toast({
        title: t("Couldn't save"),
        description: error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleGenerate = async (e: RecurringExpenseRecord) => {
    setBusyId(e.id);
    try {
      await generateRecurringExpenseBill(e.id);
      toast({
        title: t("Bill created"),
        description: t("An expense bill was created and the next due date advanced."),
        actions: [toastLinks.expenses()],
      });
    } catch (error) {
      console.error("Error generating recurring bill:", error);
      toast({
        title: t("Couldn't create bill"),
        description: error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (e: RecurringExpenseRecord) => {
    setBusyId(e.id);
    try {
      await deleteRecurringExpense(e.id);
      toast({
        title: t("Deleted"),
        description: t("The recurring expense was removed."),
        actions: [toastLinks.history()],
      });
    } catch (error) {
      console.error("Error deleting recurring expense:", error);
      toast({
        title: t("Couldn't delete"),
        description: error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusyId(null);
    }
  };

  const { formatAmount, currencyCode } = useOrganizationCurrency();

  const columns = useMemo<ColumnDef<RecurringExpenseRecord>[]>(() => {
    const defs: ColumnDef<RecurringExpenseRecord>[] = [
      {
        id: "name",
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Name")} />
        ),
        cell: ({ row }) => (
          <DataTablePrimaryText data-row-primary>{row.original.name}</DataTablePrimaryText>
        ),
        enableSorting: false,
        enableHiding: false,
        meta: { label: t("Name") },
      },
      {
        id: "cadence",
        accessorKey: "cadence",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Cadence")} />
        ),
        cell: ({ row }) => cadenceLabel(row.original.cadence),
        enableSorting: false,
        meta: { label: t("Cadence") },
      },
      {
        id: "amount",
        accessorKey: "amount",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Amount")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>
              {formatAmount(row.original.amount)}
            </DataTableAmountText>
          </div>
        ),
        enableSorting: false,
        meta: { label: t("Amount") },
      },
      {
        id: "nextDue",
        accessorKey: "nextDueDate",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Next due")} />
        ),
        cell: ({ row }) => (
          <span className="flex items-center gap-2">
            <DataTableDateText>{formatDate(row.original.nextDueDate)}</DataTableDateText>
            {row.original.nextDueDate <= today ? (
              <Badge variant="warning">{t("Due now")}</Badge>
            ) : null}
          </span>
        ),
        enableSorting: false,
        meta: { label: t("Next due") },
      },
    ];

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => {
        const expense = row.original;
        return (
          // Its buttons act on the row; they don't also open it for editing.
          <DataTableRowActions className="gap-1.5" onClick={(event) => event.stopPropagation()}>
            <Button
              variant="outline"
              size="sm"
              loading={busyId === expense.id}
              onClick={() => handleGenerate(expense)}
            >
              <ArrowClockwiseIcon />
              {t("Create bill")}
            </Button>
            <DataTableIconActionButton
              tone="danger"
              aria-label={t("Delete")}
              disabled={busyId === expense.id}
              onClick={() => setDeleting(expense)}
            >
              <TrashIcon className="h-4 w-4" />
            </DataTableIconActionButton>
          </DataTableRowActions>
        );
      },
      enableSorting: false,
      enableHiding: false,
      size: 200,
    });

    return defs;
  }, [busyId, today, currencyCode]);

  const table = useReactTable({
    data: expenses,
    columns,
    getRowId: (row) => String(row.id),
    getCoreRowModel: getCoreRowModel(),
  });

  const dueCount = expenses.filter((e) => e.nextDueDate <= today).length;
  const regionId = "recurring-expenses-list";

  return (
    <>
      {/* Used now and then: one quiet line over the ledger that says what is
          due, and opens on the list when something is. */}
      <Card>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left"
            aria-expanded={sectionOpen}
            aria-controls={regionId}
            onClick={() => setSectionOpen((current) => !current)}
          >
            <CaretDownIcon
              aria-hidden
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform duration-fast ease-kleaf",
                !sectionOpen && "-rotate-90",
              )}
            />
            <span className="text-control font-semibold">{t("Recurring expenses")}</span>
            {dueCount > 0 ? (
              <Badge variant="warning" icon={null}>
                {t("{{count}} due").replace("{{count}}", String(dueCount))}
              </Badge>
            ) : data !== undefined ? (
              <span className="truncate text-control text-muted-foreground">
                {expenses.length === 0
                  ? t("Rent, utilities, subscriptions: create each period's bill in one click.")
                  : t("{{count}} set up, none due").replace("{{count}}", String(expenses.length))}
              </span>
            ) : null}
          </button>
          <Button variant="outline" size="sm" onClick={openCreate}>
            <PlusIcon />
            {t("Add recurring expense")}
          </Button>
        </div>
        <CollapsibleRegion open={sectionOpen}>
          <div id={regionId} className="border-t border-border p-3">
            {loadFailed ? (
              <DataTableErrorState onRetry={() => void refetch()} />
            ) : data === undefined ? (
              <div aria-busy="true" className="space-y-2 p-1">
                <Skeleton className="h-3 w-64" />
                <Skeleton className="h-3 w-48" />
              </div>
            ) : expenses.length === 0 ? (
              <p className="px-1 py-2 text-control text-muted-foreground">{t("No recurring expenses yet.")}</p>
            ) : (
              <DataTable
                table={table}
                hidePagination
                pendingRowIds={busyId ? new Set([busyId]) : undefined}
                onRowClick={(expense) => openEdit(expense)}
              />
            )}
          </div>
        </CollapsibleRegion>
      </Card>

      <DeleteConfirmDialog
        open={deleting !== null}
        title={t("Delete recurring expense?")}
        description={t("No more bills will be created from it. The bills it already created stay in the ledger.")}
        itemName={deleting?.name}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const expense = deleting;
          setDeleting(null);
          if (expense) void handleDelete(expense);
        }}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <FormDialogShell
          contentClassName="max-w-xl"
          title={editing ? t("Edit recurring expense") : t("Add recurring expense")}
        >
          {/* Not a <form>: the supplier options can load after the dialog opens. */}
          <div ref={formRef} className="grid gap-4 md:grid-cols-2">
            <Field className="md:col-span-2">
              <FieldLabel htmlFor="recurring-name">
                {t("Name")} <span className="kleaf-dialog-required">*</span>
              </FieldLabel>
              <Input
                id="recurring-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (errors.name) setErrors((current) => ({ ...current, name: undefined }));
                }}
                placeholder={t("e.g. Office rent")}
                aria-required="true"
                aria-invalid={errors.name ? true : undefined}
                aria-describedby={errors.name ? "recurring-name-error" : undefined}
              />
              {errors.name && <FieldError id="recurring-name-error">{errors.name}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="recurring-amount">{t("Amount")}</FieldLabel>
              <MoneyInput
                id="recurring-amount"
                currencyCode={currencyCode}
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="recurring-cadence">{t("Cadence")}</FieldLabel>
              <Select value={cadence} onValueChange={(v) => setCadence(v as Cadence)}>
                <SelectTrigger id="recurring-cadence">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CADENCES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {cadenceLabel(c)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div id="recurring-due">
              <DatePickerField
                label={t("Next due date")}
                valueType="string"
                value={nextDueDate}
                onChange={(value) => {
                  setNextDueDate(value);
                  if (errors.date) setErrors((current) => ({ ...current, date: undefined }));
                }}
                required
              />
              {errors.date && <FieldError className="mt-1.5">{errors.date}</FieldError>}
            </div>
            <Field>
              <FieldLabel htmlFor="recurring-supplier">{t("Supplier")}</FieldLabel>
              <Select value={supplierId} onValueChange={setSupplierId}>
                <SelectTrigger id="recurring-supplier">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_SUPPLIER}>{t("No supplier")}</SelectItem>
                  {suppliers.map((supplier) => (
                    <SelectItem key={supplier.id} value={String(supplier.id)}>
                      {supplier.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button type="button" onClick={handleSave} loading={saving} loadingLabel={t("Saving…")}>
              {editing ? <FloppyDiskIcon /> : <PlusIcon />}
              {editing ? t("Update recurring expense") : t("Add recurring expense")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    </>
  );
}
