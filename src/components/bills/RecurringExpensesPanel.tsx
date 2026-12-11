import { useEffect, useMemo, useRef, useState, useId } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { PlusIcon, ArrowClockwiseIcon, FloppyDiskIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { useSupplierPicker } from "@/components/suppliers/supplier-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CollapsibleRegion, DisclosureButton } from "@/components/ui/collapsible";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { Field, FieldError, FieldLabel, FieldRow, useFieldRegistry } from "@/components/ui/field";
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
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DataTableAmountText, DataTableDateText, DataTablePrimaryText } from "@/components/ui/data-table-content";
import { Badge } from "@/components/ui/badge";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useRowDelete } from "@/hooks/use-row-delete";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t, useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { deleteRecurringExpense, generateRecurringExpenseBill, saveRecurringExpense, type RecurringExpenseRecord } from "@/lib/purchase-orders-storage";
import type { InventorySupplier } from "@/lib/suppliers-storage";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday, formatDate } from "@/lib/formats";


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
  suppliers?: InventorySupplier[];
}

export default function RecurringExpensesPanel({
  suppliers,
}: RecurringExpensesPanelProps) {
  const { timeZone } = useBusiness();
  const language = useLanguage();
  const uid = useId();
  const fields = useFieldRegistry();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringExpenseRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, error, refetch } = useRpcQuery<RecurringExpenseRecord[]>(
    api.recurringExpenses.listRecurringExpenses,
    {},
  );
  const loadFailed = Boolean(error) && data === undefined;
  const expenses = useMemo(() => data ?? [], [data]);
  const today = businessToday(timeZone);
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
  /** "" for an expense with no supplier. */
  const [supplierId, setSupplierId] = useState("");
  const supplier = useSupplierPicker({ value: supplierId, onChange: setSupplierId, records: suppliers });
  const [saving, setSaving] = useState(false);
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<{ name?: string; date?: string }>({});

  const openCreate = () => {
    setEditing(null);
    setErrors({});
    setName("");
    setAmount("");
    setCadence("monthly");
    setNextDueDate(businessToday(timeZone));
    setSupplierId("");
    setDialogOpen(true);
  };
  const openEdit = (e: RecurringExpenseRecord) => {
    setEditing(e);
    setErrors({});
    setName(e.name);
    setAmount(String(e.amount));
    setCadence(e.cadence);
    setNextDueDate(e.nextDueDate);
    setSupplierId(e.supplierId ?? "");
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const refused = {
      name: name.trim() ? undefined : t("Name is required"),
      date: nextDueDate ? undefined : t("Next due date is required"),
    };
    setErrors(refused);
    if (refused.name || refused.date) {
      fields.focus(refused.name ? "recurring-name" : "recurring-due");
      return;
    }
    setSaving(true);
    try {
      await saveRecurringExpense({
        id: editing?.id,
        expectedVersion: editing?.version,
        name: name.trim(),
        amount: Math.max(0, Number(amount) || 0),
        cadence,
        nextDueDate,
        supplierId: supplierId || null,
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
      await generateRecurringExpenseBill(e.id, e.version);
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

  const remove = useRowDelete<RecurringExpenseRecord>(expenses, (expense) => deleteRecurringExpense(expense.id), {
    rowId: (expense) => expense.id,
    name: (expense) => expense.name,
  });

  const { formatAmount, currencyCode } = useOrganizationCurrency();

  const columns = useMemo<ColumnDef<RecurringExpenseRecord>[]>(() => {
    const defs: ColumnDef<RecurringExpenseRecord>[] = [
      {
        id: "name",
        accessorKey: "name",
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.name}</DataTablePrimaryText>
        ),
        enableSorting: false,
        enableHiding: false,
        meta: { label: t("Name") },
      },
      {
        id: "cadence",
        accessorKey: "cadence",
        cell: ({ row }) => cadenceLabel(row.original.cadence),
        enableSorting: false,
        meta: { label: t("Cadence") },
      },
      {
        id: "amount",
        accessorKey: "amount",
        cell: ({ row }) => (
          <DataTableAmountText>{formatAmount(row.original.amount)}</DataTableAmountText>
        ),
        enableSorting: false,
        meta: { label: t("Amount"), align: "right" },
      },
      {
        id: "nextDue",
        accessorKey: "nextDueDate",
        cell: ({ row }) => (
          <span className="flex items-center gap-2">
            <DataTableDateText>{formatDate(row.original.nextDueDate)}</DataTableDateText>
            {row.original.nextDueDate <= today ? (
              <Badge tone="warning">{t("Due now")}</Badge>
            ) : null}
          </span>
        ),
        enableSorting: false,
        meta: { label: t("Next due") },
      },
    ];

    defs.push(
      rowActionsColumn<RecurringExpenseRecord>((expense) => (
        <>
          <IconActionButton
            aria-label={t("Create bill")}
            loading={busyId === expense.id}
            onClick={() => handleGenerate(expense)}
          >
            <ArrowClockwiseIcon />
          </IconActionButton>
          <IconActionButton
            tone="danger"
            aria-label={t("Delete")}
            disabled={busyId === expense.id}
            onClick={() => remove.ask(expense)}
          >
            <TrashIcon />
          </IconActionButton>
        </>
      )),
    );

    return defs;
  }, [busyId, today, currencyCode, remove.ask, language]);

  const table = useDataTable({
    data: expenses,
    columns,
    getRowId: (row) => String(row.id),
  });

  const dueCount = expenses.filter((e) => e.nextDueDate <= today).length;
  const regionId = "recurring-expenses-list";

  return (
    <>
      {/* Used now and then: one quiet line over the ledger that says what is
          due, and opens on the list when something is. */}
      <Card>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
          <DisclosureButton
            className="flex-1"
            open={sectionOpen}
            controls={regionId}
            onToggle={() => setSectionOpen((current) => !current)}
          >
            <span className="text-control font-semibold">{t("Recurring expenses")}</span>
            {dueCount > 0 ? (
              <Badge tone="warning" icon={null}>
                {t("{{count}} due", { count: dueCount })}
              </Badge>
            ) : data !== undefined ? (
              <span className="truncate text-control text-muted-foreground">
                {expenses.length === 0
                  ? t("Rent, utilities, subscriptions: create each period's bill in one click.")
                  : t("{{count}} set up, none due", { count: expenses.length })}
              </span>
            ) : null}
          </DisclosureButton>
          <Button variant="outline" size="sm" onClick={openCreate}>
            <PlusIcon />
            {t("Add recurring expense")}
          </Button>
        </div>
        <CollapsibleRegion open={sectionOpen}>
          <div id={regionId} className="border-t border-border p-3">
            <DataTable
              table={table}
              loading={data === undefined && !loadFailed}
              error={loadFailed ? t("Couldn't load data") : undefined}
              onRetry={() => void refetch()}
              emptyContent={t("No recurring expenses yet.")}
              pendingRowIds={remove.pendingRowIds}
              onRowClick={(expense) => openEdit(expense)}
            />
          </div>
        </CollapsibleRegion>
      </Card>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t("Delete recurring expense?")}
        description={t("No more bills will be created from it. The bills it already created stay in the ledger.")}
      />

      <FormDialogShell showsMoney
        fields={fields}
        quickAdd={[supplier.quickAdd]}
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        size="xl"
        title={editing ? t("Edit recurring expense") : t("Add recurring expense")}
      >
        <FieldRow>
          <Field name="recurring-name" className="col-span-2">
            <FieldLabel htmlFor={`${uid}-recurring-name`} required>
              {t("Name")}
            </FieldLabel>
            <Input
              id={`${uid}-recurring-name`}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errors.name) setErrors((current) => ({ ...current, name: undefined }));
              }}
              placeholder={t("e.g. Office rent")}
              aria-required="true"
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${uid}-recurring-name-error` : undefined}
            />
            {errors.name && <FieldError id={`${uid}-recurring-name-error`}>{errors.name}</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${uid}-recurring-amount`}>{t("Amount")}</FieldLabel>
            <MoneyInput
              id={`${uid}-recurring-amount`}
              currencyCode={currencyCode}
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${uid}-recurring-cadence`}>{t("Cadence")}</FieldLabel>
            <Select value={cadence} onValueChange={(v) => setCadence(v as Cadence)}>
              <SelectTrigger id={`${uid}-recurring-cadence`}>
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
          <DatePickerField
            name="recurring-due"
            label={t("Next due date")}
            required
            error={errors.date}
            value={nextDueDate}
            onChange={(value) => {
              setNextDueDate(value);
              if (errors.date) setErrors((current) => ({ ...current, date: undefined }));
            }}
          />
          <EntityPicker
            {...supplier.picker}
            id={`${uid}-recurring-supplier`}
            label={t("Supplier")}
            clearable
            noneLabel={t("No supplier")}
            placeholder={t("No supplier")}
          />
        </FieldRow>
        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button type="submit" onClick={handleSave} loading={saving} loadingLabel={t("Saving…")}>
            {editing ? <FloppyDiskIcon /> : <PlusIcon />}
            {editing ? t("Update recurring expense") : t("Add recurring expense")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </>
  );
}
