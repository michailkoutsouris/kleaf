import { useState, useId } from "react";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import type { ColumnDef } from "@tanstack/react-table";
import { RecurringPanel } from "@/components/RecurringPanel";
import { useSupplierPicker } from "@/features/suppliers/supplier-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { Field, FieldError, FieldLabel, FieldRow } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { MoneyInput } from "@/components/ui/money-input";
import { RecurrenceFields, recurrenceError, type RecurrenceDraft } from "@/components/ui/recurrence-fields";
import { DataTablePrimaryText } from "@/components/ui/data-table-content";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { deleteRecurringExpense, generateRecurringExpenseBill, saveRecurringExpense, type RecurringExpenseRecord } from "./purchase-orders-storage";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday, useDisplayMemo } from "@/lib/formats";
import { useSave } from "@/hooks/use-save";
import { maxLengths } from "@/lib/validation";
import { recurringExpenseSchema } from "./form-schemas";
import { DEFAULT_RECURRENCE, normalizeRecurrence } from "@/shared/recurrence";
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
  const read = useRpcQuery(api.recurringExpenses.listRecurringExpenses, {});

  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [recurrence, setRecurrence] = useState<RecurrenceDraft>(DEFAULT_RECURRENCE);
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
    setRecurrence(DEFAULT_RECURRENCE);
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
          recurrence: normalizeRecurrence(recurrence) ?? DEFAULT_RECURRENCE,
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

  const nameColumns = useDisplayMemo<ColumnDef<RecurringExpenseRecord>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        cell: ({ row }) => <DataTablePrimaryText>{row.original.name}</DataTablePrimaryText>,
        enableSorting: false,
        enableHiding: false,
        meta: { label: t("Name") },
      },
    ],
    [],
  );

  return (
    <>
      <RecurringPanel<RecurringExpenseRecord>
        kind="recurring_expense"
        read={read}
        title={t("Recurring expenses")}
        hint={t("Rent, utilities, subscriptions: create each period's expense in one click.")}
        empty={t("No recurring expenses yet.")}
        exportName="recurring-expenses"
        nameColumns={nameColumns}
        name={(expense) => expense.name}
        create={{
          label: t("Create expense"),
          run: (expense) => generateRecurringExpenseBill(expense.id, expense.version),
          done: {
            title: t("Expense created"),
            description: t("An expense was created and the next due date advanced."),
            actions: [toastLinks.expenses()],
          },
          failed: t("Couldn't create expense"),
        }}
        remove={deleteRecurringExpense}
        removeNote={t("No more expenses will be created from it. The expenses it already created stay in the ledger.")}
        onAdd={openCreate}
        onEdit={openEdit}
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
              setRecurrence(next ?? DEFAULT_RECURRENCE);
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
