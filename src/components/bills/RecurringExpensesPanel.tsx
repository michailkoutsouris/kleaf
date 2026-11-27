import { useEffect, useMemo, useState } from "react";
import {
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  ChevronDown,
  ChevronUp,
  Plus,
  Receipt,
  RefreshCw,
  Save,
  Trash2,
  X,
} from "@/components/ui/phosphor-icons";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { DataTableAmountText } from "@/components/ui/data-table-content";
import "@/components/ui/data-table/types";
import { Badge } from "@/components/ui/badge";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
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

  const { data } = useRpcQuery<RecurringExpenseRecord[]>(
    api.recurringExpenses.listRecurringExpenses,
    {},
  );
  const expenses = useMemo(() => data ?? [], [data]);
  const today = businessToday();
  const [sectionOpen, setSectionOpen] = useState(false);
  // Opens when any is due, so the due ones show; posting the last one leaves it open.
  const anyDue = expenses.some((e) => e.nextDueDate <= today);
  useEffect(() => {
    if (anyDue) setSectionOpen(true);
  }, [anyDue]);

  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [cadence, setCadence] = useState<Cadence>("monthly");
  const [nextDueDate, setNextDueDate] = useState("");
  const [supplierId, setSupplierId] = useState<string>(NO_SUPPLIER);
  const [saving, setSaving] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setAmount("");
    setCadence("monthly");
    setNextDueDate(businessToday());
    setSupplierId(NO_SUPPLIER);
    setDialogOpen(true);
  };
  const openEdit = (e: RecurringExpenseRecord) => {
    setEditing(e);
    setName(e.name);
    setAmount(String(e.amount));
    setCadence(e.cadence);
    setNextDueDate(e.nextDueDate);
    setSupplierId(e.supplierId ?? NO_SUPPLIER);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim() || !nextDueDate) {
      toast({ title: t("Validation error"), description: t("Name and next due date are required"), variant: "destructive" });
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
          <span className="font-medium">{row.original.name}</span>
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
            {formatDate(row.original.nextDueDate)}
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
        const due = expense.nextDueDate <= today;
        return (
          // Its buttons act on the row; they don't also open it for editing.
          <div
            className="flex items-center justify-end gap-1.5"
            onClick={(event) => event.stopPropagation()}
          >
            <Button
              variant={due ? "default" : "outline"}
              size="sm"
              disabled={busyId === expense.id}
              onClick={() => handleGenerate(expense)}
            >
              <RefreshCw className="mr-1 h-3.5 w-3.5" />
              {t("Create bill")}
            </Button>
            <DataTableIconActionButton
              tone="danger"
              aria-label={t("Delete")}
              disabled={busyId === expense.id}
              onClick={() => handleDelete(expense)}
            >
              <Trash2 className="h-4 w-4" />
            </DataTableIconActionButton>
          </div>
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

  return (
    <div className="space-y-3">
      <Collapsible open={sectionOpen} onOpenChange={setSectionOpen}>
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-primary" />
                {t("Recurring expenses")}
              </CardTitle>
              <CardDescription className="font-body">
                {t("Rent, utilities, subscriptions — generate each period's bill in one click.")}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 sm:shrink-0">
              <Button variant="outline" onClick={openCreate}>
                <Plus className="mr-1.5 h-4 w-4" />
                {t("Add recurring expense")}
              </Button>
              <CollapsibleTrigger asChild>
                <Button
                  variant="ghost"
                  className="w-full justify-center px-0 sm:w-[var(--control-h)] sm:min-w-[var(--control-h)] sm:shrink-0"
                  aria-label={
                    sectionOpen
                      ? t("Collapse recurring expenses")
                      : t("Expand recurring expenses")
                  }
                >
                  {sectionOpen ? (
                    <ChevronUp className="h-5 w-5" />
                  ) : (
                    <ChevronDown className="h-5 w-5" />
                  )}
                </Button>
              </CollapsibleTrigger>
            </div>
          </CardHeader>
          <CollapsibleContent asChild>
            <CardContent className="space-y-4">
      {expenses.length === 0 ? (
        <p className="rounded-md border border-border bg-secondary/20 px-3 py-4 text-sm text-muted-foreground">
          {t("No recurring expenses yet.")}
        </p>
      ) : (
        <DataTable
          table={table}
          className="gap-0"
          hidePagination
          onRowClick={(expense) => openEdit(expense)}
        />
              )}
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <FormDialogShell
          module="suppliers-orders"
          contentClassName="max-w-3xl"
          title={editing ? t("Edit recurring expense") : t("Add recurring expense")}
        >
          <div className="space-y-3">
            <Field>
              <FieldLabel htmlFor="recurring-name">{t("Name")}</FieldLabel>
              <Input
                id="recurring-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("e.g. Office rent")}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="recurring-amount">{t("Amount")}</FieldLabel>
                <Input
                  id="recurring-amount"
                  type="number"
                  inputMode="decimal"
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
            </div>
            <DatePickerField
              label={t("Next due date")}
              valueType="string"
              value={nextDueDate}
              onChange={setNextDueDate}
              required
            />
            <Field>
              <FieldLabel htmlFor="recurring-supplier">{t("Supplier")}</FieldLabel>
              <Select value={supplierId} onValueChange={setSupplierId}>
                <SelectTrigger id="recurring-supplier">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_SUPPLIER}>
                    {t("No supplier")}
                  </SelectItem>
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
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={saving}
            >
              <X />
              {t("Cancel")}
            </Button>
            <Button type="button" onClick={handleSave} disabled={saving}>
              {editing ? <Save /> : <Plus />}
              {saving
                ? t("Saving...")
                : editing
                  ? t("Update recurring expense")
                  : t("Add recurring expense")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    </div>
  );
}
