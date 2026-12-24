import { useCallback, useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { relatedListPreset } from "@/components/ui/data-table/related";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { DataTableCodeText, DataTableDateText, DataTableNumericText, DataTablePlaceholder, DataTablePrimaryText } from "@/components/ui/data-table-content";
import { Figure } from "@/components/ui/figure";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { LabelValue } from "@/components/ui/label-value";
import { PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { staffNames } from "@/features/personnel/personnel-ui";
import { useRowDelete } from "@/hooks/use-row-delete";
import { formatDate, formatHours, RECORD_DATE, useDisplayMemo } from "@/lib/formats";
import { t, useLanguage } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { JOB_HOURS } from "@/shared/field-limits";
import { roundTo } from "@/shared/rounding";
import { useVehicleLookup, vehicleColumns, vehicleSearchFields, VEHICLE_COLUMNS } from "./vehicle-columns";
import { deleteJobHours, type JobHoursRecord, type VehicleRecord } from "./vehicles-storage";

const NONE: JobHoursRecord[] = [];

/** What some entries come to. */
export const sumHours = (entries: readonly JobHoursRecord[]) => roundTo(entries.reduce((sum, entry) => sum + entry.hours, 0), JOB_HOURS.decimals);

interface JobHoursTableProps {
  /** Undefined until they are read. */
  entries: JobHoursRecord[] | undefined;
  vehicles: VehicleRecord[];
  /** Why they could not be read. */
  error?: string;
  onRetry?: () => void;
  /** None where an entry is only read (a cancelled order's). */
  onEdit?: (entry: JobHoursRecord) => void;
  onDeleted?: (entry: JobHoursRecord) => void;
  /** One order's hours, in its own dialog: no order or vehicle columns, no toolbar. */
  related?: boolean;
  emptyLabel?: string;
}

/** Hours worked on repair orders: who, which day, how long. The sum in the toolbar is of the rows its filters leave. */
export function JobHoursTable({ entries, vehicles, error, onRetry, onEdit, onDeleted, related = false, emptyLabel }: JobHoursTableProps) {
  const rows = entries ?? NONE;
  const language = useLanguage();
  const { data: staff } = useRpcQuery(api.personnel.listPersonnel, {});
  // Everyone on file, so the filter still names a picked person in a period without their hours.
  const names = useMemo(() => staffNames(staff ?? [], language), [staff, language]);
  const personOf = useCallback((entry: JobHoursRecord) => names.get(entry.personnelId) ?? entry.personName ?? entry.personnelId, [names]);
  const vehiclesByPublicId = useVehicleLookup(vehicles);
  const remove = useRowDelete(
    rows,
    async (entry: JobHoursRecord, options) => {
      await deleteJobHours(entry.id, options);
      onDeleted?.(entry);
    },
    { kind: "job_hours", rowId: (entry) => entry.id, name: (entry) => `${personOf(entry)} · ${formatDate(entry.date, RECORD_DATE)}` },
  );
  const askDelete = remove.ask;

  const columns = useDisplayMemo<ColumnDef<JobHoursRecord>[]>(
    () => [
      {
        id: "person",
        accessorKey: "personnelId",
        cell: ({ row }) => <DataTablePrimaryText>{personOf(row.original)}</DataTablePrimaryText>,
        sortingFn: (a, b) => personOf(a.original).localeCompare(personOf(b.original)),
        filterFn: arrIncludesExact,
        enableHiding: false,
        meta: { label: t("Person"), variant: "multiSelect", options: [...names].map(([value, label]) => ({ value, label })), exportValue: personOf },
      },
      {
        id: "date",
        accessorKey: "date",
        cell: ({ row }) => <DataTableDateText>{formatDate(row.original.date, RECORD_DATE)}</DataTableDateText>,
        meta: { label: t("Date") },
      },
      {
        id: "order",
        accessorKey: "repairOrderId",
        cell: ({ row }) => <DataTableCodeText>{row.original.repairOrderId}</DataTableCodeText>,
        enableSorting: false,
        enableHiding: false,
        meta: {
          label: t("Repair order"),
          variant: "text",
          placeholder: t(RECORD_WORDING.job_hours.search),
          search: (entry) => [entry.repairOrderId, personOf(entry), entry.personName, entry.notes, ...vehicleSearchFields(vehiclesByPublicId, entry)],
        },
      },
      ...vehicleColumns<JobHoursRecord>(vehiclesByPublicId),
      {
        id: "hours",
        accessorKey: "hours",
        cell: ({ row }) => <DataTableNumericText>{formatHours(row.original.hours)}</DataTableNumericText>,
        meta: { label: t("Hours"), align: "right" },
      },
      {
        id: "notes",
        accessorFn: (entry) => entry.notes ?? "",
        cell: ({ getValue }) => getValue<string>() || <DataTablePlaceholder />,
        enableSorting: false,
        meta: { label: t("Notes"), truncate: true },
      },
      rowActionsColumn<JobHoursRecord>((entry) => (
        <>
          {onEdit ? (
            <IconActionButton type="button" aria-label={t(RECORD_WORDING.job_hours.edit)} onClick={() => onEdit(entry)}>
              <PencilIcon />
            </IconActionButton>
          ) : null}
          <IconActionButton type="button" tone="danger" aria-label={t(RECORD_WORDING.job_hours.delete)} onClick={() => askDelete(entry)}>
            <TrashIcon />
          </IconActionButton>
        </>
      )),
    ],
    [names, personOf, vehiclesByPublicId, onEdit, askDelete],
  );

  const preset = relatedListPreset(related, ["order", ...VEHICLE_COLUMNS]);
  const table = useDataTable({
    data: rows,
    columns,
    getRowId: (entry) => entry.id,
    initialState: { sorting: [{ id: "date", desc: true }], columnVisibility: preset.columnVisibility },
  });

  return (
    <>
      <DataTable
        table={table}
        loading={entries === undefined && !error}
        error={entries === undefined ? error : undefined}
        onRetry={onRetry}
        onRowClick={onEdit}
        pendingRowIds={remove.pendingRowIds}
        emptyContent={emptyLabel}
      >
        {preset.toolbar ? (
          <DataTableToolbar table={table} exportName="job-hours">
            <span className="self-center whitespace-nowrap text-control">
              <LabelValue label={t("Total")}>
                <Figure>{formatHours(sumHours(table.getFilteredRowModel().rows.map((row) => row.original)))}</Figure>
              </LabelValue>
            </span>
          </DataTableToolbar>
        ) : null}
      </DataTable>
      <DeleteConfirmDialog {...remove.dialogProps} title={t(RECORD_WORDING.job_hours.delete)} />
    </>
  );
}
