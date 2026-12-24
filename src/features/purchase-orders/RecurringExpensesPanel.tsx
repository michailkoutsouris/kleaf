import { useEffect, useMemo, useRef, useState, useId } from "react";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowClockwiseIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { AddRecordButton } from "@/components/ui/add-record-button";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { useSupplierPicker } from "@/features/suppliers/supplier-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Card } from "@/components/ui/card";
import { CollapsibleRegion, DisclosureButton } from "@/components/ui/collapsible";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { Field, FieldError, FieldLabel, FieldRow } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { MoneyInput } from "@/components/ui/money-input";
import { RecurrenceFields, recurrenceError, recurrenceLabel, type RecurrenceDraft } from "@/components/ui/recurrence-fields";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DataTableAmountText, DataTableDateText, DataTablePrimaryText } from "@/components/ui/data-table-content";
import { Badge } from "@/components/ui/badge";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { useRowDelete } from "@/hooks/use-row-delete";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import { deleteRecurringExpense, generateRecurringExpenseBill, saveRecurringExpense, type RecurringExpenseRecord } from "./purchase-orders-storage";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { businessToday, formatDate, useDisplayMemo } from "@/lib/formats";
import { useSave } from "@/hooks/use-save";
import { errorToast } from "@/lib/errors";
import { maxLengths } from "@/lib/validation";
import { recurringExpenseSchema } from "./form-schemas";
import {
  DEFAULT_RECURRING_EXPENSE_RECURRENCE,
  isRecurringExpenseDue,
  normalizeRecurrence,
} from "@/shared/recurrence";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

const MAX = maxLengths(recurringExpenseSchema);

export default function RecurringExpensesPanel() {
  const { timeZone } = useBusiness();
  const uid = useId();
  const form = useFormErrors<"name" | "amount" | "nextDueDate" | "repeatUntil">();
  const { fields, errors } = form;
  const dialog = useDialogTarget<RecurringExpenseRecord>();
  const editing = dialog.record;
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, error, refetch } = useRpcQuery(
    api.recurringExpenses.listRecurringExpenses,
    {},
  );
  const loadFailed = Boolean(error) && data === undefined;
  const expenses = useMemo(() => data ?? [], [data]);
  const today = businessToday(timeZone);
  const [sectionOpen, setSectionOpen] = useState(false);
  // Once the first answer arrives it opens if any is due, so the due ones show (or
  // if the list failed to load, so the retry shows). After that it is the owner's.
  const anyDue = expenses.some((e) => isRecurringExpenseDue(e, today));
  const openDecided = useRef(false);
  useEffect(() => {
    if (openDecided.current || (data === undefined && !loadFailed)) return;
    openDecided.current = true;
    if (anyDue || loadFailed) setSectionOpen(true);
  }, [data, anyDue, loadFailed]);

  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [recurrence, setRecurrence] = useState<RecurrenceDraft>(DEFAULT_RECURRING_EXPENSE_RECURRENCE);
  const [nextDueDate, setNextDueDate] = useState("");
  /** "" for an expense with no supplier. */
  const [supplierId, setSupplierId] = useState("");
  const supplier = useSupplierPicker({ value: supplierId, onChange: setSupplierId });
  const { saving, save, conflictDialog } = useSave();

  const openCreate = () => {
    dialog.openNew();
    form.reset();
    setName("");
    setAmount("");
    setRecurrence(DEFAULT_RECURRING_EXPENSE_RECURRENCE);
    setNextDueDate(businessToday(timeZone));
    setSupplierId("");
  };
  const openEdit = (e: RecurringExpenseRecord) => {
    dialog.openEdit(e);
    form.reset();
    setName(e.name);
    setAmount(String(e.amount));
    setRecurrence(e.recurrence);
    setNextDueDate(e.nextDueDate);
    setSupplierId(e.supplierId ?? "");
  };

  const handleSave = async () => {
    const data = form.check(recurringExpenseSchema, { name, amount, nextDueDate }, {
      also: { repeatUntil: recurrenceError(recurrence) },
    });
    if (!data) return;
    await save(
      async (atVersion) => {
        await saveRecurringExpense({
          id: editing?.id,
          expectedVersion: atVersion ?? editing?.version,
          name: data.name,
          amount: data.amount,
          recurrence: normalizeRecurrence(recurrence) ?? DEFAULT_RECURRING_EXPENSE_RECURRENCE,
          nextDueDate: data.nextDueDate,
          supplierId: supplierId || null,
        });
        recordSavedToast("recurring_expense", { isNew: !editing, name: data.name });
      },
      {
        silent: true,
        errorTitle: t("Couldn't save"),
        onSaved: dialog.close,
        onReload: dialog.close,
      },
    );
  };

  const handleGenerate = async (e: RecurringExpenseRecord) => {
    setBusyId(e.id);
    try {
      await generateRecurringExpenseBill(e.id, e.version);
      toast({
        title: t("Expense created"),
        description: t("An expense was created and the next due date advanced."),
        actions: [toastLinks.expenses()],
      });
    } catch (error) {
      errorToast(t("Couldn't create expense"), error);
    } finally {
      setBusyId(null);
    }
  };

  const remove = useRowDelete<RecurringExpenseRecord>(expenses, (expense, options) => deleteRecurringExpense(expense.id, options), {
    kind: "recurring_expense",
    rowId: (expense) => expense.id,
    name: (expense) => expense.name,
  });
  const askDelete = remove.ask;

  const { formatAmount } = useBusinessCurrency();

  const columns = useDisplayMemo<ColumnDef<RecurringExpenseRecord>[]>(() => {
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
        id: "recurrence",
        accessorFn: (row) => recurrenceLabel(row.recurrence),
        enableSorting: false,
        meta: { label: t("Repeats") },
      },
      {
        id: "amount",
        accessorKey: "amount",
        cell: ({ row }) => (
          <DataTableAmountText>{formatAmount(row.original.amount)}</DataTableAmountText>
        ),
        enableSorting: false,
        meta: { label: t("Amount"), align: "right", money: true },
      },
      {
        id: "nextDue",
        accessorKey: "nextDueDate",
        cell: ({ row }) => !row.original.isActive ? (
          <Badge tone="neutral">{t("Ended")}</Badge>
        ) : (
          <span className="flex items-center gap-2">
            <DataTableDateText>{formatDate(row.original.nextDueDate)}</DataTableDateText>
            {isRecurringExpenseDue(row.original, today) ? (
              row.original.nextDueDate <= today ? (
                <Badge tone="warning">{t("Due now")}</Badge>
              ) : (
                <Badge tone="info">{t("Due soon")}</Badge>
              )
            ) : null}
          </span>
        ),
        enableSorting: false,
        meta: { label: t("Next due") },
      },
      rowActionsColumn<RecurringExpenseRecord>((expense) => (
        <>
          <IconActionButton
            aria-label={t("Create expense")}
            loading={busyId === expense.id}
            onClick={() => handleGenerate(expense)}
          >
            <ArrowClockwiseIcon />
          </IconActionButton>
          <IconActionButton
            tone="danger"
            aria-label={t(RECORD_WORDING.recurring_expense.delete)}
            disabled={busyId === expense.id}
            onClick={() => askDelete(expense)}
          >
            <TrashIcon />
          </IconActionButton>
        </>
      )),
    ];

    return defs;
  }, [busyId, today, formatAmount, askDelete]);

  const table = useDataTable({
    data: expenses,
    columns,
    getRowId: (row) => row.id,
  });

  const dueCount = expenses.filter((e) => isRecurringExpenseDue(e, today)).length;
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
                  ? t("Rent, utilities, subscriptions: create each period's expense in one click.")
                  : t("{{count}} set up, none due", { count: expenses.length })}
              </span>
            ) : null}
          </DisclosureButton>
          <AddRecordButton kind="recurring_expense" variant="outline" size="sm" onClick={openCreate} />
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
            >
              <DataTableToolbar table={table} exportName="recurring-expenses" />
            </DataTable>
          </div>
        </CollapsibleRegion>
      </Card>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(RECORD_WORDING.recurring_expense.delete)}
        description={t("No more expenses will be created from it. The expenses it already created stay in the ledger.")}
      />

      <FormDialogShell showsMoney
        fields={fields}
        quickAdd={[supplier.quickAdd]}
        open={dialog.open}
        onClose={dialog.close}
        size="xl"
        title={dialogWording("recurring_expense", !editing).title}
      >
        <FieldRow>
          <Field name="name" className="col-span-2">
            <FieldLabel htmlFor={`${uid}-recurring-name`} required>
              {t("Name")}
            </FieldLabel>
            <Input
              id={`${uid}-recurring-name`}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                form.clear("name");
              }}
              placeholder={t("e.g. Office rent")}
              maxLength={MAX.name}
              aria-required="true"
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${uid}-recurring-name-error` : undefined}
            />
            {errors.name && <FieldError id={`${uid}-recurring-name-error`}>{errors.name}</FieldError>}
          </Field>
          <Field name="amount">
            <FieldLabel htmlFor={`${uid}-recurring-amount`} required>
              {t("Amount")}
            </FieldLabel>
            <MoneyInput
              id={`${uid}-recurring-amount`}
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                form.clear("amount");
              }}
              aria-required="true"
              aria-invalid={errors.amount ? true : undefined}
              aria-describedby={errors.amount ? `${uid}-recurring-amount-error` : undefined}
            />
            {errors.amount && <FieldError id={`${uid}-recurring-amount-error`}>{errors.amount}</FieldError>}
          </Field>
          <DatePickerField
            name="nextDueDate"
            label={t("Next due date")}
            required
            error={errors.nextDueDate}
            value={nextDueDate}
            onChange={(value) => {
              setNextDueDate(value);
              form.clear("nextDueDate");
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
        <div className="mt-4 space-y-4">
          <RecurrenceFields
            required
            weekdays={false}
            value={recurrence}
            onChange={(next) => {
              setRecurrence(next ?? DEFAULT_RECURRING_EXPENSE_RECURRENCE);
              form.clear("repeatUntil");
            }}
            error={errors.repeatUntil}
          />
        </div>
        <FormDialogFooter cancel="Cancel" busy={saving}>
          <SaveButton isNew={!editing} onClick={handleSave} loading={saving}>
            {dialogWording("recurring_expense", !editing).save}
          </SaveButton>
        </FormDialogFooter>
      </FormDialogShell>
      {conflictDialog}
    </>
  );
}
