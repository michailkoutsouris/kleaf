// What repeats, over the ledger it feeds: recurring expenses on Expenses, recurring sales on Sales. One quiet
// line that says what is due, and opens on the list when something is. Nothing in it posts on its own: each
// row's button creates the next one.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { AddRecordButton } from "@/components/ui/add-record-button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { CollapsibleRegion, DisclosureButton } from "@/components/ui/collapsible";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { DataTableAmountText, DataTableDateText } from "@/components/ui/data-table-content";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { ArrowClockwiseIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { recurrenceLabel } from "@/components/ui/recurrence-fields";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { useEventCallback } from "@/hooks/use-event-callback";
import { useRowDelete } from "@/hooks/use-row-delete";
import { errorToast } from "@/lib/errors";
import { businessToday, formatDate, formatMoney, useDisplayMemo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import { toast } from "@/lib/toast";
import { isRecurringDue, type RecurrenceRule } from "@/shared/recurrence";

interface RecurringRow {
  id: string;
  amount: number;
  /** What a recurring sale was agreed in; an expense is in the business currency. */
  currency?: string;
  recurrence: RecurrenceRule;
  nextDueDate: string;
  isActive: boolean;
}

export function RecurringPanel<Row extends RecurringRow>({
  kind,
  read: { data, error, refetch },
  title,
  hint,
  empty,
  exportName,
  nameColumns,
  name,
  create,
  remove,
  removeNote,
  onAdd,
  onEdit,
}: {
  kind: "recurring_expense" | "recurring_sale";
  /** The read of the list. */
  read: { data: Row[] | undefined; error: unknown; refetch: () => unknown };
  title: string;
  /** What it is for, said while there are none. */
  hint: string;
  empty: string;
  exportName: string;
  /** The columns that say what repeats, before the repeat, the amount and the next date. Keep their identity. */
  nameColumns: ColumnDef<Row>[];
  /** What a deletion calls the row. */
  name: (row: Row) => string;
  /** The row's one click: makes the next one. */
  create: { label: string; run: (row: Row) => Promise<unknown>; done: Parameters<typeof toast>[0]; failed: string };
  remove: (id: string, options: { cascade: boolean }) => Promise<unknown>;
  /** What a deletion leaves alone. */
  removeNote: string;
  onAdd: () => void;
  onEdit: (row: Row) => void;
}) {
  const { timeZone } = useBusiness();
  const { currencyCode } = useBusinessCurrency();
  const regionId = useId();
  const [busyId, setBusyId] = useState<string | null>(null);
  const loadFailed = Boolean(error) && data === undefined;
  const rows = useMemo(() => data ?? [], [data]);
  const today = businessToday(timeZone);
  const dueCount = rows.filter((row) => isRecurringDue(row, today)).length;
  const anyDue = dueCount > 0;
  const [sectionOpen, setSectionOpen] = useState(false);
  // Once the first answer arrives it opens if any is due, so the due ones show (or
  // if the list failed to load, so the retry shows). After that it is the owner's.
  const openDecided = useRef(false);
  useEffect(() => {
    if (openDecided.current || (data === undefined && !loadFailed)) return;
    openDecided.current = true;
    if (anyDue || loadFailed) setSectionOpen(true);
  }, [data, anyDue, loadFailed]);

  const createNext = useEventCallback(async (row: Row) => {
    setBusyId(row.id);
    try {
      await create.run(row);
      toast(create.done);
    } catch (error) {
      errorToast(create.failed, error);
    } finally {
      setBusyId(null);
    }
  });

  const deletion = useRowDelete<Row>(rows, (row, options) => remove(row.id, options), { kind, rowId: (row) => row.id, name });
  const askDelete = deletion.ask;

  const createLabel = create.label;
  const columns = useDisplayMemo<ColumnDef<Row>[]>(
    () => [
      ...nameColumns,
      {
        id: "recurrence",
        accessorFn: (row) => recurrenceLabel(row.recurrence),
        enableSorting: false,
        meta: { label: t("Repeats") },
      },
      {
        id: "amount",
        accessorFn: (row) => row.amount,
        cell: ({ row }) => <DataTableAmountText>{formatMoney(row.original.amount, row.original.currency ?? currencyCode)}</DataTableAmountText>,
        enableSorting: false,
        meta: { label: t("Amount"), align: "right", money: true },
      },
      {
        id: "nextDue",
        accessorFn: (row) => row.nextDueDate,
        cell: ({ row }) =>
          !row.original.isActive ? (
            <Badge tone="neutral">{t("Ended")}</Badge>
          ) : (
            <span className="flex items-center gap-2">
              <DataTableDateText>{formatDate(row.original.nextDueDate)}</DataTableDateText>
              {isRecurringDue(row.original, today) ? (
                row.original.nextDueDate <= today ? <Badge tone="warning">{t("Due now")}</Badge> : <Badge tone="info">{t("Due soon")}</Badge>
              ) : null}
            </span>
          ),
        enableSorting: false,
        meta: { label: t("Next due") },
      },
      rowActionsColumn<Row>((row) => (
        <>
          <IconActionButton aria-label={createLabel} loading={busyId === row.id} onClick={() => createNext(row)}>
            <ArrowClockwiseIcon />
          </IconActionButton>
          <IconActionButton tone="danger" aria-label={t(RECORD_WORDING[kind].delete)} disabled={busyId === row.id} onClick={() => askDelete(row)}>
            <TrashIcon />
          </IconActionButton>
        </>
      )),
    ],
    [nameColumns, busyId, today, currencyCode, askDelete, createNext, createLabel, kind],
  );

  const table = useDataTable({ data: rows, columns, getRowId: (row) => row.id });

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
          <DisclosureButton className="flex-1" open={sectionOpen} controls={regionId} onToggle={() => setSectionOpen((current) => !current)}>
            <span className="text-control font-semibold">{title}</span>
            {dueCount > 0 ? (
              <Badge tone="warning" icon={null}>
                {t("{{count}} due", { count: dueCount })}
              </Badge>
            ) : data !== undefined ? (
              <span className="truncate text-control text-muted-foreground">
                {rows.length === 0 ? hint : t("{{count}} set up, none due", { count: rows.length })}
              </span>
            ) : null}
          </DisclosureButton>
          <AddRecordButton kind={kind} variant="outline" size="sm" onClick={onAdd} />
        </div>
        <CollapsibleRegion open={sectionOpen}>
          <div id={regionId} className="border-t border-border p-3">
            <DataTable
              table={table}
              loading={data === undefined && !loadFailed}
              error={loadFailed ? t("Couldn't load data") : undefined}
              onRetry={() => void refetch()}
              emptyContent={empty}
              pendingRowIds={deletion.pendingRowIds}
              onRowClick={onEdit}
            >
              <DataTableToolbar table={table} exportName={exportName} />
            </DataTable>
          </div>
        </CollapsibleRegion>
      </Card>

      <DeleteConfirmDialog {...deletion.dialogProps} title={t(RECORD_WORDING[kind].delete)} description={removeNote} />
    </>
  );
}
