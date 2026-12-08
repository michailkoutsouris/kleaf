import { useMemo, useState, type ComponentType } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
} from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from "@/components/ui/context-menu";
import { BuildingsIcon, BuildingApartmentIcon, CarIcon, CopyIcon, MapPinIcon, PencilIcon, PhoneIcon, StarIcon, StorefrontIcon, TrashIcon, WarehouseIcon } from "@/components/ui/phosphor-icons";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { retryAction, toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { LOCATION_TYPE_LABELS } from "@/components/locations/LocationDialog";
import { copyText } from "@/lib/desktop";
import {
  deleteLocation,
  LOCATION_TYPES,
  type LocationRecord,
  type LocationType,
} from "@/lib/locations-storage";

/* ── Types ─────────────────────────────────────────────────────────── */

interface LocationsTableProps {
  locations: LocationRecord[];
  onEdit: (location: LocationRecord) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const typeLabel = (type: string) =>
  t(LOCATION_TYPE_LABELS[type as LocationType] ?? type);

/* ── Type chips ────────────────────────────────────────────────────────
   A location's type is not a status, so its chip is neutral: the icon
   tells the types apart. The same icons feed the faceted filter options. */

const TYPE_CHIP: Record<
  LocationType,
  { icon: ComponentType<{ className?: string }> }
> = {
  warehouse: { icon: WarehouseIcon },
  store: { icon: StorefrontIcon },
  office: { icon: BuildingsIcon },
  garage: { icon: CarIcon },
  site: { icon: MapPinIcon },
  other: { icon: BuildingApartmentIcon },
};

/* ── Main table: the list recipe (DESIGN.md). The page owns the empty
   dataset; this table owns search, filters and "no match". ─────────── */

const LocationsTable = ({
  locations,
  onEdit,
  filterRequest,
}: LocationsTableProps) => {
  const { toast } = useToast();
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    location: LocationRecord | null;
  }>({ open: false, location: null });
  // The row being deleted steps back at once and stays so until the list is
  // read again without it; a refusal brings it back.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());

  const copyToClipboard = async (value: string) => {
    try {
      await copyText(value);
      toast({ title: t("Copied"), description: value });
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: t("Please try again."),
        variant: "destructive",
        actions: [retryAction(() => void copyToClipboard(value))],
      });
    }
  };

  const confirmDelete = async ({ cascade }: { cascade: boolean }) => {
    const location = deleteDialog.location;
    if (!location) return;

    setPendingRowIds(new Set([location.publicId]));
    try {
      await deleteLocation(location.publicId, { cascade });
      toast({
        title: t("Location deleted"),
        description: location.name,
        actions: [toastLinks.history()],
      });
      setDeleteDialog({ open: false, location: null });
    } catch (error) {
      setPendingRowIds(new Set());
      const message =
        error instanceof Error ? error.message : t("Please try again.");
      toast({
        title: t("Couldn't delete the location"),
        description: t(message),
        variant: "destructive",
      });
    }
  };

  const columns = useMemo<ColumnDef<LocationRecord>[]>(() => {
    const defs: ColumnDef<LocationRecord>[] = [
      {
        id: "name",
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Name")} />
        ),
        cell: ({ row }) => (
          <span className="flex min-w-0 items-center gap-2">
            <DataTablePrimaryText>{row.original.name}</DataTablePrimaryText>
            {/* The one accent in the list: the location new records start from. */}
            {row.original.isDefault ? (
              <Badge icon={StarIcon}>{t("Default")}</Badge>
            ) : null}
          </span>
        ),
        // The toolbar's text filter searches across everything the row
        // shows, matching the previous search behaviour.
        filterFn: (row, _columnId, value) => {
          const query = String(value ?? "").toLowerCase();
          if (!query) return true;
          const location = row.original;
          return [
            location.name,
            location.code,
            location.city,
            location.address,
            location.phone,
            typeLabel(location.type),
          ].some((field) => field?.toLowerCase().includes(query));
        },
        meta: {
          label: t("Name"),
          variant: "text",
          placeholder: t("Search locations..."),
        },
        enableHiding: false,
      },
      {
        id: "code",
        accessorKey: "code",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Code")} />
        ),
        cell: ({ row }) =>
          row.original.code ? (
            <DataTableCodeText>{row.original.code}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          ),
        meta: { label: t("Code") },
      },
      {
        id: "type",
        accessorKey: "type",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => {
          const chip = TYPE_CHIP[row.original.type] ?? TYPE_CHIP.other;
          return (
            <Badge variant="secondary" icon={chip.icon}>
              {typeLabel(row.original.type)}
            </Badge>
          );
        },
        sortingFn: (a, b) =>
          typeLabel(a.original.type).localeCompare(typeLabel(b.original.type)),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: LOCATION_TYPES.map((type) => ({
            value: type,
            label: typeLabel(type),
            icon: (TYPE_CHIP[type] ?? TYPE_CHIP.other).icon,
          })),
        },
      },
      {
        id: "city",
        accessorKey: "city",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("City")} />
        ),
        cell: ({ row }) =>
          row.original.city || <DataTablePlaceholder>-</DataTablePlaceholder>,
        meta: { label: t("City") },
      },
      {
        id: "phone",
        accessorKey: "phone",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Phone")} />
        ),
        cell: ({ row }) =>
          row.original.phone || <DataTablePlaceholder>-</DataTablePlaceholder>,
        enableSorting: false,
        meta: { label: t("Phone") },
      },
    ];

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => (
        <DataTableRowActions>
          <DataTableIconActionButton
            aria-label={t("Edit location")}
            onClick={() => onEdit(row.original)}
          >
            <PencilIcon className="h-4 w-4" />
          </DataTableIconActionButton>
          <DataTableIconActionButton
            tone="danger"
            aria-label={t("Delete location")}
            onClick={() =>
              setDeleteDialog({ open: true, location: row.original })
            }
          >
            <TrashIcon className="h-4 w-4" />
          </DataTableIconActionButton>
        </DataTableRowActions>
      ),
      enableSorting: false,
      enableHiding: false,
      size: 88,
    });

    return defs;
  }, [onEdit]);

  const table = useReactTable({
    data: locations,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "name", desc: false }],
      // "All" preselected — pagination kicks in only when the user picks a size.
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Row actions stay visible during horizontal scroll.
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  return (
    <>
      <DataTable
        table={table} filterRequest={filterRequest}
        onRowClick={onEdit}
        summaryLabel={t("locations")}
        pendingRowIds={pendingRowIds}
        rowContextMenu={(location) => (
          <>
            <ContextMenuItem onSelect={() => onEdit(location)}>
              <PencilIcon className="h-4 w-4" />
              {t("Edit location")}
            </ContextMenuItem>
            <ContextMenuSeparator />
            {location.code ? (
              <ContextMenuItem
                onSelect={() => void copyToClipboard(location.code ?? "")}
              >
                <CopyIcon className="h-4 w-4" />
                {t("Copy ID")}
                <span className="ml-auto font-mono text-xs text-muted-foreground">
                  {location.code}
                </span>
              </ContextMenuItem>
            ) : null}
            <ContextMenuItem
              onSelect={() => void copyToClipboard(location.name)}
            >
              <CopyIcon className="h-4 w-4" />
              {t("Copy name")}
            </ContextMenuItem>
            {location.phone ? (
              <ContextMenuItem
                onSelect={() => void copyToClipboard(location.phone ?? "")}
              >
                <PhoneIcon className="h-4 w-4" />
                {t("Copy phone")}
              </ContextMenuItem>
            ) : null}
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                onSelect={() => setDeleteDialog({ open: true, location })}
              >
                <TrashIcon className="h-4 w-4" />
                {t("Delete location")}
              </ContextMenuItem>
            </>
          </>
        )}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        open={deleteDialog.open}
        onCancel={() => setDeleteDialog({ open: false, location: null })}
        onConfirm={confirmDelete}
        title={t("Delete location?")}
        description={t(
          "Records assigned to this location must be reassigned before it can be deleted.",
        )}
        itemName={deleteDialog.location?.name}
        entityType="location"
        entityId={deleteDialog.location?.publicId}
      />
    </>
  );
};

export default LocationsTable;
