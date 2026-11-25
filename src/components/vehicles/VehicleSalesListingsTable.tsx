import { useCallback, useMemo, useState } from "react";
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
import { Invoice, Pencil, Trash2 } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import {
  deleteVehicleSalesListing,
  updateVehicleSalesListingStatus,
  type VehicleRecord,
  type VehicleSalesListingRecord,
  type VehicleSalesListingStatus,
} from "@/lib/vehicles-storage";
import { StatusTimeline } from "./StatusTimeline";
import {
  LISTING_STATUS_LABELS,
  formatVehicleCurrency,
  formatVehicleHeadline,
} from "./vehicle-ui";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

interface VehicleSalesListingsTableProps {
  listings: VehicleSalesListingRecord[];
  vehicles: VehicleRecord[];
  onEdit: (listing: VehicleSalesListingRecord) => void;
  onMarkSold: (listing: VehicleSalesListingRecord) => void;
  onChanged?: () => void;
}

const LISTING_STEPS: Array<{
  value: VehicleSalesListingStatus;
  label: string;
  locked?: boolean;
}> = [
  { value: "draft", label: LISTING_STATUS_LABELS.draft },
  { value: "available", label: LISTING_STATUS_LABELS.available },
  { value: "reserved", label: LISTING_STATUS_LABELS.reserved },
  { value: "sold", label: LISTING_STATUS_LABELS.sold, locked: true },
];

const LISTING_SIDE_STATES: Array<{
  value: VehicleSalesListingStatus;
  label: string;
  tone?: "destructive" | "muted";
  icon?: "x";
}> = [
  {
    value: "withdrawn",
    label: LISTING_STATUS_LABELS.withdrawn,
    tone: "muted",
  },
];

const VehicleSalesListingsTable = ({
  listings,
  vehicles,
  onEdit,
  onMarkSold,
  onChanged,
}: VehicleSalesListingsTableProps) => {
  const { currencyCode } = useOrganizationCurrency();
  const { toast } = useToast();
  const [pendingDelete, setPendingDelete] =
    useState<VehicleSalesListingRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  const vehiclesByPublicId = useMemo(() => {
    const map = new Map<string, VehicleRecord>();
    vehicles.forEach((vehicle) => map.set(vehicle.publicId, vehicle));
    return map;
  }, [vehicles]);

  const runStatusChange = useCallback(
    async (
      listing: VehicleSalesListingRecord,
      next: VehicleSalesListingStatus,
    ) => {
      if (next === listing.listingStatus) return;
      if (next === "sold") {
        // Selling requires customer + price + payment — open dedicated dialog.
        onMarkSold(listing);
        return;
      }
      setActingId(listing.publicId);
      try {
        await updateVehicleSalesListingStatus(
          listing.publicId,
          next as Exclude<VehicleSalesListingStatus, "sold">,
        );
        toast({
          title: t("Changes saved"),
          description: t("Your updates have been saved."),
        });
        onChanged?.();
      } finally {
        setActingId(null);
      }
    },
    [onMarkSold, onChanged, toast],
  );

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteVehicleSalesListing(pendingDelete.publicId);
      toast({
        title: t("Deleted"),
        description: t("The item has been removed."),
      });
      onChanged?.();
      setPendingDelete(null);
    } catch (error) {
      toast({
        title: t("Couldn't delete"),
        description:
          error instanceof Error ? error.message : t("Failed to delete"),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const columns = useMemo<ColumnDef<VehicleSalesListingRecord>[]>(
    () => [
      {
        id: "vehicle",
        accessorFn: (row) => {
          const vehicle = row.vehiclePublicId
            ? vehiclesByPublicId.get(row.vehiclePublicId)
            : undefined;
          return vehicle ? formatVehicleHeadline(vehicle) : "";
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Vehicle")} />
        ),
        cell: ({ row }) => {
          const vehicle = row.original.vehiclePublicId
            ? vehiclesByPublicId.get(row.original.vehiclePublicId)
            : undefined;
          return vehicle ? (
            <DataTableTextStack>
              <DataTablePrimaryText>
                {formatVehicleHeadline(vehicle)}
              </DataTablePrimaryText>
              {vehicle.licensePlate ? (
                <DataTableSecondaryText>
                  <DataTableCodeText>{vehicle.licensePlate}</DataTableCodeText>
                </DataTableSecondaryText>
              ) : null}
            </DataTableTextStack>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          );
        },
        // The toolbar's text filter replicates the previous multi-field
        // search: listing id, description, vehicle headline, plate, VIN.
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLowerCase();
          if (!term) return true;
          const listing = row.original;
          const vehicle = listing.vehiclePublicId
            ? vehiclesByPublicId.get(listing.vehiclePublicId)
            : undefined;
          const haystack = [
            listing.publicId,
            listing.description,
            vehicle ? formatVehicleHeadline(vehicle) : "",
            vehicle?.licensePlate,
            vehicle?.vin,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return haystack.includes(term);
        },
        sortingFn: (a, b) => {
          const va = a.original.vehiclePublicId
            ? vehiclesByPublicId.get(a.original.vehiclePublicId)
            : undefined;
          const vb = b.original.vehiclePublicId
            ? vehiclesByPublicId.get(b.original.vehiclePublicId)
            : undefined;
          return formatVehicleHeadline(va ?? {}).localeCompare(
            formatVehicleHeadline(vb ?? {}),
          );
        },
        meta: {
          label: t("Vehicle"),
          variant: "text",
          placeholder: t("Search..."),
        },
        enableHiding: false,
      },
      {
        id: "askingPrice",
        accessorKey: "askingPrice",
        header: ({ column }) => (
          <div className="text-right">
            <DataTableColumnHeader column={column} label={t("Asking Price")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            {typeof row.original.askingPrice === "number" ? (
              <DataTableAmountText>
                {formatVehicleCurrency(row.original.askingPrice, currencyCode)}
              </DataTableAmountText>
            ) : (
              <DataTablePlaceholder>—</DataTablePlaceholder>
            )}
          </div>
        ),
        sortingFn: (a, b) =>
          (a.original.askingPrice ?? 0) - (b.original.askingPrice ?? 0),
        meta: { label: t("Asking Price") },
      },
      {
        id: "acquisitionCost",
        accessorKey: "acquisitionCost",
        header: ({ column }) => (
          <div className="text-right">
            <DataTableColumnHeader
              column={column}
              label={t("Acquisition Cost")}
            />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            {typeof row.original.acquisitionCost === "number" ? (
              <DataTableAmountText>
                {formatVehicleCurrency(row.original.acquisitionCost, currencyCode)}
              </DataTableAmountText>
            ) : (
              <DataTablePlaceholder>—</DataTablePlaceholder>
            )}
          </div>
        ),
        enableSorting: false,
        meta: { label: t("Acquisition Cost") },
      },
      {
        id: "listedAt",
        accessorKey: "listedAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Listed")} />
        ),
        cell: ({ row }) =>
          row.original.listedAt ? (
            <DataTableDateText>{row.original.listedAt}</DataTableDateText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        sortingFn: (a, b) =>
          (a.original.listedAt ?? "").localeCompare(b.original.listedAt ?? ""),
        meta: { label: t("Listed") },
      },
      {
        id: "listingStatus",
        accessorKey: "listingStatus",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Status")} />
        ),
        cell: ({ row }) => (
          <StatusTimeline<VehicleSalesListingStatus>
            steps={LISTING_STEPS}
            current={row.original.listingStatus}
            sideStates={LISTING_SIDE_STATES}
            disabled={actingId === row.original.publicId}
            onSelect={(next) => runStatusChange(row.original, next)}
          />
        ),
        enableSorting: false,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: (
            Object.keys(LISTING_STATUS_LABELS) as Array<
              keyof typeof LISTING_STATUS_LABELS
            >
          ).map((value) => ({
            value,
            label: t(LISTING_STATUS_LABELS[value]),
          })),
        },
        size: 280,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const listing = row.original;
          const closed =
            listing.listingStatus === "sold" ||
            listing.listingStatus === "withdrawn";
          return (
            // Always-visible action buttons — never a dots menu.
            <div className="flex items-center justify-end gap-1">
              {!closed ? (
                <DataTableIconActionButton
                  aria-label={t("Send for invoicing")}
                  tone="accent"
                  onClick={() => onMarkSold(listing)}
                >
                  <Invoice className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              <DataTableIconActionButton
                aria-label={t("Edit")}
                onClick={() => onEdit(listing)}
                disabled={closed}
              >
                <Pencil className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => setPendingDelete(listing)}
                disabled={closed}
              >
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </div>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 124,
      },
    ],
    [
      vehiclesByPublicId,
      actingId,
      runStatusChange,
      onEdit,
      onMarkSold,
      currencyCode,
    ],
  );

  const table = useReactTable({
    data: listings,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "listedAt", desc: true }],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  if (listings.length === 0) {
    return (
      <DataTableZeroState
        icon={
          <StaticModuleIcon module="vehicles" className="h-12 w-12 opacity-50" />
        }
        title={t("No sales listings match your filters")}
        description={t(
          "Try adjusting your search or filters to find what you need.",
        )}
      />
    );
  }

  return (
    <>
      <DataTable table={table} summaryLabel={t("Sales Listings")}>
        <DataTableToolbar table={table} />
      </DataTable>
      <DeleteConfirmDialog
        open={Boolean(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
        title={t("Delete Listing")}
        description={t("This action cannot be undone.")}
        itemName={pendingDelete?.publicId}
        onConfirm={handleConfirmDelete}
        isLoading={deleting}
      />
    </>
  );
};

export default VehicleSalesListingsTable;
