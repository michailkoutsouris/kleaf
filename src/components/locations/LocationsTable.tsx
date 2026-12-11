import { useMemo, type Ref } from "react";
import type { ColumnDef, ColumnFiltersState, Table } from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { PencilIcon, StarIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { Badge } from "@/components/ui/badge";
import { useRowDelete } from "@/hooks/use-row-delete";
import { t, useLanguage } from "@/lib/i18n";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableCodeText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { LOCATION_TYPE } from "@/components/locations/location-ui";
import {
  deleteLocation,
  type LocationRecord,
} from "@/lib/locations-storage";

/* ── Types ─────────────────────────────────────────────────────────── */

interface LocationsTableProps {
  locations: LocationRecord[];
  onEdit: (location: LocationRecord) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
  /** The table, for the page's CSV export (DataTable `instanceRef`). */
  instanceRef?: Ref<Table<LocationRecord>>;
}

/* ── Main table: the list recipe (DESIGN.md). The page owns the empty
   dataset; this table owns search, filters and "no match". ─────────── */

const LocationsTable = ({
  locations,
  onEdit,
  filterRequest,
  instanceRef,
}: LocationsTableProps) => {
  const language = useLanguage();
  const remove = useRowDelete<LocationRecord>(
    locations,
    (location, { cascade }) => deleteLocation(location.publicId, { cascade }),
    { name: (location) => location.name, entityType: "location" },
  );

  const columns = useMemo<ColumnDef<LocationRecord>[]>(() => {
    const defs: ColumnDef<LocationRecord>[] = [
      {
        id: "name",
        accessorKey: "name",
        cell: ({ row }) => (
          <span className="flex min-w-0 items-center gap-2">
            <DataTablePrimaryText>{row.original.name}</DataTablePrimaryText>
            {/* The one accent in the list: the location new records start from. */}
            {row.original.isDefault ? (
              <Badge icon={StarIcon}>{t("Default")}</Badge>
            ) : null}
          </span>
        ),
        meta: {
          label: t("Name"),
          variant: "text",
          placeholder: t("Search locations..."),
          // Everything the row shows, and the address.
          search: (location) => [
            location.name,
            location.code,
            location.city,
            location.address,
            location.phone,
            LOCATION_TYPE.label(location.type),
          ],
        },
        enableHiding: false,
      },
      {
        id: "code",
        accessorKey: "code",
        cell: ({ row }) =>
          row.original.code ? (
            <DataTableCodeText>{row.original.code}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Code") },
      },
      {
        id: "type",
        accessorKey: "type",
        cell: ({ row }) => {
          return (
            <Badge tone="neutral" icon={LOCATION_TYPE.icon(row.original.type) ?? LOCATION_TYPE.icon("other")}>
              {LOCATION_TYPE.label(row.original.type)}
            </Badge>
          );
        },
        sortingFn: (a, b) =>
          LOCATION_TYPE.label(a.original.type).localeCompare(LOCATION_TYPE.label(b.original.type)),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: LOCATION_TYPE.options(),
        },
      },
      {
        id: "city",
        accessorKey: "city",
        cell: ({ row }) =>
          row.original.city || <DataTablePlaceholder />,
        meta: { label: t("City") },
      },
      {
        id: "address",
        accessorKey: "address",
        cell: ({ row }) =>
          row.original.address || <DataTablePlaceholder />,
        meta: { label: t("Address"), truncate: true },
      },
      {
        id: "postalCode",
        accessorKey: "postalCode",
        cell: ({ row }) =>
          row.original.postalCode || <DataTablePlaceholder />,
        meta: { label: t("Postal code") },
      },
      {
        id: "phone",
        accessorKey: "phone",
        cell: ({ row }) =>
          row.original.phone || <DataTablePlaceholder />,
        enableSorting: false,
        meta: { label: t("Phone") },
      },
      {
        id: "isDefault",
        accessorFn: (location) => (location.isDefault ? t("Default") : ""),
        cell: ({ row }) =>
          row.original.isDefault ? t("Default") : <DataTablePlaceholder />,
        meta: { label: t("Default") },
      },
    ];

    defs.push(
      rowActionsColumn<LocationRecord>(
        (row) => (
          <>
            <IconActionButton
              aria-label={t("Edit location")}
              onClick={() => onEdit(row)}
            >
              <PencilIcon />
            </IconActionButton>
            <IconActionButton
              tone="danger"
              aria-label={t("Delete location")}
              onClick={() => remove.ask(row)}
            >
              <TrashIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 2 },
      ),
    );

    return defs;
  }, [onEdit, remove.ask, language]);

  const table = useDataTable({
    data: locations,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "name", desc: false }],
      // The address, postal code and default flag are a click away, under Columns.
      columnVisibility: { address: false, postalCode: false, isDefault: false },
    },
  });

  return (
    <>
      <DataTable
        table={table} filterRequest={filterRequest} instanceRef={instanceRef}
        onRowClick={onEdit}
        summaryLabel={t("locations")}
        pendingRowIds={remove.pendingRowIds}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t("Delete location?")}
        description={t("Records assigned to this location must be reassigned before it can be deleted.")}
      />
    </>
  );
};

export default LocationsTable;
