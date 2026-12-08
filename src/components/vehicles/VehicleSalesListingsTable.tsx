import { useMemo, useState } from "react";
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
import { InvoiceIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { StatusSelect } from "@/components/ui/status-select";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import {
  deleteVehicleSalesListing,
  updateVehicleSalesListingStatus,
  type VehicleRecord,
  type VehicleSalesListingRecord,
  type VehicleSalesListingStatus,
} from "@/lib/vehicles-storage";
import {
  LISTING_STATUS_LABELS,
  LISTING_STATUS_TONES,
  formatVehicleCurrency,
  formatVehicleDate,
  formatVehicleHeadline,
  statusOptions,
} from "./vehicle-ui";
import { useRowDelete } from "./use-row-delete";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

interface VehicleSalesListingsTableProps {
  listings: VehicleSalesListingRecord[];
  vehicles: VehicleRecord[];
  onEdit: (listing: VehicleSalesListingRecord) => void;
  onMarkSold: (listing: VehicleSalesListingRecord) => void;
  onChanged?: () => void;
  /** One vehicle's listings on its own page: no vehicle columns, toolbar or pager. */
  related?: boolean;
  /** The line shown when there are no rows (a related list). */
  emptyLabel?: string;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const VehicleSalesListingsTable = ({
  listings,
  vehicles,
  onEdit,
  onMarkSold,
  onChanged,
  related = false,
  emptyLabel,
  filterRequest,
}: VehicleSalesListingsTableProps) => {
  const { currencyCode } = useOrganizationCurrency();
  const { toast } = useToast();
  const [actingId, setActingId] = useState<string | null>(null);
  const remove = useRowDelete<VehicleSalesListingRecord>(
    (listing) => deleteVehicleSalesListing(listing.publicId),
    onChanged,
  );

  const vehiclesByPublicId = useMemo(() => {
    const map = new Map<string, VehicleRecord>();
    vehicles.forEach((vehicle) => map.set(vehicle.publicId, vehicle));
    return map;
  }, [vehicles]);

  // A sale takes the buyer, the price and the payment: only its own dialog reaches "Sold".
  const options = useMemo(() => statusOptions(LISTING_STATUS_LABELS, LISTING_STATUS_TONES, ["sold"]), []);

  const runStatusChange = async (listing: VehicleSalesListingRecord, next: VehicleSalesListingStatus) => {
    if (next === listing.listingStatus) return;
    if (next === "sold") {
      onMarkSold(listing);
      return;
    }
    setActingId(listing.publicId);
    try {
      await updateVehicleSalesListingStatus(listing.publicId, next);
      toast({ title: t("Changes saved"), description: t("Your updates have been saved."), actions: [toastLinks.vehicleTab("listings")] });
      onChanged?.();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? error.message : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setActingId(null);
    }
  };

  const columns = useMemo<ColumnDef<VehicleSalesListingRecord>[]>(
    () => [
      {
        id: "vehicle",
        accessorFn: (row) => {
          const vehicle = row.vehiclePublicId ? vehiclesByPublicId.get(row.vehiclePublicId) : undefined;
          return vehicle ? formatVehicleHeadline(vehicle) : "";
        },
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Vehicle")} />,
        cell: ({ getValue, row }) =>
          getValue<string>() ? (
            <DataTablePrimaryText>{getValue<string>()}</DataTablePrimaryText>
          ) : (
            <DataTableCodeText>{row.original.publicId}</DataTableCodeText>
          ),
        // The toolbar's search reads the listing, its description, vehicle, plate and VIN.
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLowerCase();
          if (!term) return true;
          const listing = row.original;
          const vehicle = listing.vehiclePublicId ? vehiclesByPublicId.get(listing.vehiclePublicId) : undefined;
          return [
            listing.publicId,
            listing.description,
            vehicle ? formatVehicleHeadline(vehicle) : "",
            vehicle?.licensePlate,
            vehicle?.vin,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(term);
        },
        meta: { label: t("Vehicle"), variant: "text", placeholder: t("Search...") },
        enableHiding: false,
      },
      {
        id: "licensePlate",
        accessorFn: (row) =>
          (row.vehiclePublicId ? vehiclesByPublicId.get(row.vehiclePublicId)?.licensePlate : undefined) ?? "",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("License Plate")} />,
        cell: ({ getValue }) =>
          getValue<string>() ? (
            <DataTableCodeText>{getValue<string>()}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        enableSorting: false,
        meta: { label: t("License Plate") },
      },
      {
        id: "listedAt",
        accessorKey: "listedAt",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Listed")} />,
        cell: ({ row }) =>
          row.original.listedAt ? (
            <DataTableDateText>{formatVehicleDate(row.original.listedAt)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        sortingFn: (a, b) => (a.original.listedAt ?? "").localeCompare(b.original.listedAt ?? ""),
        meta: { label: t("Listed") },
      },
      {
        id: "listingStatus",
        accessorKey: "listingStatus",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Status")} />,
        cell: ({ row }) => (
          <StatusSelect
            label={t("Status")}
            value={row.original.listingStatus}
            options={options}
            disabled={actingId === row.original.publicId}
            onChange={(next) => void runStatusChange(row.original, next)}
          />
        ),
        enableSorting: false,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: options.map(({ value, label }) => ({ value, label })),
        },
      },
      {
        // Off until asked for in Columns: what was paid matters less day to day than the asking price.
        id: "acquisitionCost",
        accessorKey: "acquisitionCost",
        header: ({ column }) => (
          <div className="text-right">
            <DataTableColumnHeader column={column} label={t("Acquisition Cost")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            {typeof row.original.acquisitionCost === "number" ? (
              <DataTableAmountText>{formatVehicleCurrency(row.original.acquisitionCost, currencyCode)}</DataTableAmountText>
            ) : (
              <DataTablePlaceholder>—</DataTablePlaceholder>
            )}
          </div>
        ),
        enableSorting: false,
        meta: { label: t("Acquisition Cost") },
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
              <DataTableAmountText>{formatVehicleCurrency(row.original.askingPrice, currencyCode)}</DataTableAmountText>
            ) : (
              <DataTablePlaceholder>—</DataTablePlaceholder>
            )}
          </div>
        ),
        sortingFn: (a, b) => (a.original.askingPrice ?? 0) - (b.original.askingPrice ?? 0),
        meta: { label: t("Asking Price") },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const listing = row.original;
          const closed = listing.listingStatus === "sold" || listing.listingStatus === "withdrawn";
          return (
            <DataTableRowActions>
              {!closed ? (
                <DataTableIconActionButton
                  aria-label={t("Send for invoicing")}
                  onClick={() => onMarkSold(listing)}
                >
                  <InvoiceIcon className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              <DataTableIconActionButton aria-label={t("Edit")} onClick={() => onEdit(listing)} disabled={closed}>
                <PencilIcon className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => remove.ask(listing)}
                disabled={closed}
              >
                <TrashIcon className="h-4 w-4" />
              </DataTableIconActionButton>
            </DataTableRowActions>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 124,
      },
    ],
    [vehiclesByPublicId, actingId, options, onEdit, onMarkSold, currencyCode, remove.ask],
  );

  const table = useReactTable({
    data: listings,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "listedAt", desc: true }],
      columnVisibility: related
        ? { acquisitionCost: false, vehicle: false, licensePlate: false }
        : { acquisitionCost: false },
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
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
        // A sold or withdrawn listing is not edited any more.
        onRowClick={onEdit}
        rowClickable={(listing) => listing.listingStatus !== "sold" && listing.listingStatus !== "withdrawn"}
        summaryLabel={t("Sales Listings")}
        hidePagination={related}
        pendingRowIds={remove.pendingRowIds}
        emptyContent={emptyLabel}
      >
        {related ? null : <DataTableToolbar table={table} />}
      </DataTable>
      <DeleteConfirmDialog
        open={Boolean(remove.pending)}
        onCancel={remove.cancel}
        title={t("Delete Listing")}
        description={t("This action cannot be undone.")}
        itemName={remove.pending?.publicId}
        onConfirm={remove.confirm}
        isLoading={remove.deleting}
      />
    </>
  );
};

export default VehicleSalesListingsTable;
