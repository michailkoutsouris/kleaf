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
import {
  Building2,
  BuildingApartment,
  Car,
  Copy,
  MapPin,
  Pencil,
  Phone,
  Star,
  Storefront,
  Trash2,
  Warehouse,
} from "@/components/ui/phosphor-icons";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { DataTableCodeText } from "@/components/ui/data-table-content";
import { ACTION_ACCENTS } from "@/components/ui/actions-dialog";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { LOCATION_TYPE_LABELS } from "@/components/locations/LocationDialog";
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
  canManage?: boolean;
}

const typeLabel = (type: string) =>
  t(LOCATION_TYPE_LABELS[type as LocationType] ?? type);

/* ── Type chips ────────────────────────────────────────────────────────
   Colour lives on the chip only (ACTION_ACCENTS vocabulary); the same
   icons feed the faceted filter options. */

const TYPE_CHIP: Record<
  LocationType,
  { icon: ComponentType<{ className?: string }>; accent: string }
> = {
  warehouse: { icon: Warehouse, accent: ACTION_ACCENTS.amber },
  store: { icon: Storefront, accent: ACTION_ACCENTS.sky },
  office: { icon: Building2, accent: ACTION_ACCENTS.violet },
  garage: { icon: Car, accent: ACTION_ACCENTS.indigo },
  site: { icon: MapPin, accent: ACTION_ACCENTS.emerald },
  other: { icon: BuildingApartment, accent: ACTION_ACCENTS.slate },
};

/* ── Main table (DiceUI data-table composition, locations preview) ──── */

const LocationsTable = ({
  locations,
  onEdit,
  canManage = true,
}: LocationsTableProps) => {
  const { toast } = useToast();
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    location: LocationRecord | null;
  }>({ open: false, location: null });
  const [isDeleting, setIsDeleting] = useState(false);

  const copyToClipboard = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: t("Copied"), description: value });
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: t("Please try again."),
        variant: "destructive",
      });
    }
  };

  const confirmDelete = async ({ cascade }: { cascade: boolean }) => {
    if (!deleteDialog.location) return;

    setIsDeleting(true);
    try {
      await deleteLocation(deleteDialog.location.publicId, { cascade });
      toast({
        title: t("Location deleted"),
        description: deleteDialog.location.name,
      });
      setDeleteDialog({ open: false, location: null });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : t("Please try again.");
      toast({
        title: t("Couldn't delete the location"),
        description: t(message),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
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
          <>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-semibold leading-tight text-foreground">
                {row.original.name}
              </span>
              {row.original.isDefault ? (
                <Badge icon={Star}>{t("Default")}</Badge>
              ) : null}
            </div>
            {row.original.code ? (
              <DataTableCodeText className="mt-1 block">
                {row.original.code}
              </DataTableCodeText>
            ) : null}
          </>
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
        id: "type",
        accessorKey: "type",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => {
          const chip = TYPE_CHIP[row.original.type] ?? TYPE_CHIP.other;
          return (
            <Badge icon={chip.icon} className={chip.accent}>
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
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {row.original.city || "—"}
          </span>
        ),
        meta: { label: t("City") },
      },
      {
        id: "phone",
        accessorKey: "phone",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Phone")} />
        ),
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {row.original.phone || "—"}
          </span>
        ),
        enableSorting: false,
        meta: { label: t("Phone") },
      },
    ];

    if (canManage) {
      defs.push({
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => (
          // Always-visible action buttons — never a dots menu.
          <div className="flex items-center justify-end gap-1">
            <DataTableIconActionButton
              aria-label={t("Edit location")}
              onClick={() => onEdit(row.original)}
            >
              <Pencil className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              tone="danger"
              aria-label={t("Delete location")}
              onClick={() =>
                setDeleteDialog({ open: true, location: row.original })
              }
            >
              <Trash2 className="h-4 w-4" />
            </DataTableIconActionButton>
          </div>
        ),
        enableSorting: false,
        enableHiding: false,
        size: 88,
      });
    }

    return defs;
  }, [canManage, onEdit]);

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

  if (locations.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="locations" className="h-10 w-10" />}
        title={t("No locations yet")}
        description={t(
          "Create your first location — new products, personnel and orders require one.",
        )}
      />
    );
  }

  return (
    <>
      <DataTable
        table={table}
        summaryLabel={t("locations")}
        rowContextMenu={(location) => (
          <>
            {canManage ? (
              <ContextMenuItem onSelect={() => onEdit(location)}>
                <Pencil className="h-4 w-4" />
                {t("Edit location")}
              </ContextMenuItem>
            ) : null}
            {canManage ? <ContextMenuSeparator /> : null}
            {location.code ? (
              <ContextMenuItem
                onSelect={() => void copyToClipboard(location.code ?? "")}
              >
                <Copy className="h-4 w-4" />
                {t("Copy ID")}
                <span className="ml-auto font-mono text-xs text-muted-foreground">
                  {location.code}
                </span>
              </ContextMenuItem>
            ) : null}
            <ContextMenuItem
              onSelect={() => void copyToClipboard(location.name)}
            >
              <Copy className="h-4 w-4" />
              {t("Copy name")}
            </ContextMenuItem>
            {location.phone ? (
              <ContextMenuItem
                onSelect={() => void copyToClipboard(location.phone ?? "")}
              >
                <Phone className="h-4 w-4" />
                {t("Copy phone")}
              </ContextMenuItem>
            ) : null}
            {canManage ? (
              <>
                <ContextMenuSeparator />
                <ContextMenuItem
                  className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                  onSelect={() => setDeleteDialog({ open: true, location })}
                >
                  <Trash2 className="h-4 w-4" />
                  {t("Delete location")}
                </ContextMenuItem>
              </>
            ) : null}
          </>
        )}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        open={deleteDialog.open}
        onCancel={() => setDeleteDialog({ open: false, location: null })}
        onConfirm={confirmDelete}
        isLoading={isDeleting}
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
