import type { TileFilters } from "@/components/ui/data-table/tile-filters";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { PencilIcon, StarIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { Badge, VocabularyBadge } from "@/components/ui/badge";
import { useRowDelete } from "@/hooks/use-row-delete";
import { t } from "@/lib/i18n";
import { useDisplayMemo } from "@/lib/formats";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DataTableCodeText, DataTableContactLink, DataTablePlaceholder, DataTablePrimaryText } from "@/components/ui/data-table-content";
import { LOCATION_TYPE } from "./location-ui";
import {
  deleteLocation,
  type LocationRecord,
} from "./locations-storage";
import { RECORD_WORDING } from "@/lib/record-wording";

/** The filters a metric tile opens this table with (useTileFilters). */
export const LOCATION_FILTERS = {
  warehouses: [{ id: "type", value: ["warehouse"] }],
  stores: [{ id: "type", value: ["store"] }],
} satisfies Record<string, TileFilters>;

interface LocationsTableProps {
  locations: LocationRecord[];
  onEdit: (location: LocationRecord) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

// DESIGN.md, "List page": the page owns the empty dataset; this table owns
// search, filters and "no match".
const LocationsTable = ({
  locations,
  onEdit,
  filterRequest,
}: LocationsTableProps) => {
  const remove = useRowDelete<LocationRecord>(
    locations,
    (location, options) => deleteLocation(location.publicId, options),
    { kind: "location", name: (location) => location.name },
  );
  const askDelete = remove.ask;

  const columns = useDisplayMemo<ColumnDef<LocationRecord>[]>(() => {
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
          placeholder: t(RECORD_WORDING.location.search),
          // Everything the row shows, and the address.
          search: (location) => [
            location.name,
            location.code,
            location.city,
            location.address,
            location.phone,
            LOCATION_TYPE.label(location.type),
          ],
          searchPhones: (location) => [location.phone],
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
            <VocabularyBadge vocabulary={LOCATION_TYPE} value={row.original.type} />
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
        cell: ({ row }) => <DataTableContactLink kind="phone" value={row.original.phone} />,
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
      rowActionsColumn<LocationRecord>(
        (row) => (
          <>
            <IconActionButton
              aria-label={t(RECORD_WORDING.location.edit)}
              onClick={() => onEdit(row)}
            >
              <PencilIcon />
            </IconActionButton>
            <IconActionButton
              tone="danger"
              aria-label={t(RECORD_WORDING.location.delete)}
              onClick={() => askDelete(row)}
            >
              <TrashIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 2 },
      ),
    ];

    return defs;
  }, [onEdit, askDelete]);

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
        table={table} filterRequest={filterRequest}
        onRowClick={onEdit}
        pendingRowIds={remove.pendingRowIds}
      >
        <DataTableToolbar table={table} exportName="locations" />
      </DataTable>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(RECORD_WORDING.location.delete)}
        description={t("Records assigned to this location must be reassigned before it can be deleted.")}
      />
    </>
  );
};

export default LocationsTable;
