import { useMemo, useState } from "react";
import { statusesOutOfReach } from "@/shared/vocabulary";
import { LISTING_MACHINE, LISTING_STATUSES } from "@/shared/vocabularies";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { InvoiceIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { StatusSelect } from "@/components/ui/status-select";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t, useLanguage } from "@/lib/i18n";
import {
  deleteVehicleSalesListing,
  updateVehicleSalesListingStatus,
  type VehicleRecord,
  type VehicleSalesListingRecord,
  type VehicleSalesListingStatus,
} from "@/lib/vehicles-storage";
import {
  LISTING_STATUS,
  formatVehicleCurrency,
  formatVehicleDate,
} from "./vehicle-ui";
import { useVehicleLookup, vehicleColumns, vehicleListPreset } from "./vehicle-columns";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

// A sale takes the buyer, the price and the payment: only its own dialog reaches "Sold".
const optionsFor = (from: VehicleSalesListingStatus) =>
  LISTING_STATUS.options(statusesOutOfReach(LISTING_MACHINE, LISTING_STATUSES.values, from));

interface VehicleSalesListingsTableProps {
  listings: VehicleSalesListingRecord[];
  vehicles: VehicleRecord[];
  onEdit: (listing: VehicleSalesListingRecord) => void;
  onMarkSold: (listing: VehicleSalesListingRecord) => void;
  /** One vehicle's listings on its own page: no vehicle columns or toolbar. */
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
  related = false,
  emptyLabel,
  filterRequest,
}: VehicleSalesListingsTableProps) => {
  const language = useLanguage();
  const { currencyCode } = useOrganizationCurrency();
  const [actingId, setActingId] = useState<string | null>(null);
  const remove = useRowDelete<VehicleSalesListingRecord>(
    listings,
    (listing) => deleteVehicleSalesListing(listing.publicId),
    { name: (listing) => listing.publicId },
  );
  const vehiclesByPublicId = useVehicleLookup(vehicles);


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
      // The toolbar's search reads the listing, its description and its vehicle.
      ...vehicleColumns<VehicleSalesListingRecord>(vehiclesByPublicId, (listing) => [
        listing.publicId,
        listing.description,
      ]),
      {
        id: "listedAt",
        accessorKey: "listedAt",
        cell: ({ row }) =>
          row.original.listedAt ? (
            <DataTableDateText>{formatVehicleDate(row.original.listedAt)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        sortingFn: (a, b) => (a.original.listedAt ?? "").localeCompare(b.original.listedAt ?? ""),
        meta: { label: t("Listed") },
      },
      {
        id: "listingStatus",
        accessorKey: "listingStatus",
        cell: ({ row }) => (
          <StatusSelect
            label={t("Status")}
            value={row.original.listingStatus}
            options={optionsFor(row.original.listingStatus)}
            disabled={actingId === row.original.publicId}
            onChange={(next) => void runStatusChange(row.original, next)}
          />
        ),
        enableSorting: false,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: LISTING_STATUS.options().map(({ value, label }) => ({ value, label })),
        },
      },
      {
        // Off until asked for in Columns: what was paid matters less day to day than the asking price.
        id: "acquisitionCost",
        accessorKey: "acquisitionCost",
        cell: ({ row }) =>
          typeof row.original.acquisitionCost === "number" ? (
            <DataTableAmountText>{formatVehicleCurrency(row.original.acquisitionCost, currencyCode)}</DataTableAmountText>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
        meta: { label: t("Acquisition Cost"), align: "right" },
      },
      {
        id: "askingPrice",
        accessorKey: "askingPrice",
        cell: ({ row }) =>
          typeof row.original.askingPrice === "number" ? (
            <DataTableAmountText>{formatVehicleCurrency(row.original.askingPrice, currencyCode)}</DataTableAmountText>
          ) : (
            <DataTablePlaceholder />
          ),
        sortingFn: (a, b) => (a.original.askingPrice ?? 0) - (b.original.askingPrice ?? 0),
        meta: { label: t("Asking Price"), align: "right" },
      },
      rowActionsColumn<VehicleSalesListingRecord>(
        (listing) => {
          const closed = listing.listingStatus === "sold" || listing.listingStatus === "withdrawn";
          return (
            <>
              {!closed ? (
                <IconActionButton aria-label={t("Mark as sold")} onClick={() => onMarkSold(listing)}>
                  <InvoiceIcon />
                </IconActionButton>
              ) : null}
              <IconActionButton aria-label={t("Edit")} onClick={() => onEdit(listing)} disabled={closed}>
                <PencilIcon />
              </IconActionButton>
              <IconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => remove.ask(listing)}
                disabled={closed}
              >
                <TrashIcon />
              </IconActionButton>
            </>
          );
        },
        { buttons: 3 },
      ),
    ],
    [vehiclesByPublicId, actingId, onEdit, onMarkSold, currencyCode, remove.ask, language],
  );

  const preset = vehicleListPreset(related, { acquisitionCost: false });
  const table = useDataTable({
    data: listings,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "listedAt", desc: true }],
      columnVisibility: preset.columnVisibility,
    },
  });

  return (
    <>
      <DataTable
        table={table} filterRequest={filterRequest}
        // A sold or withdrawn listing is not edited any more.
        onRowClick={onEdit}
        rowClickable={(listing) => listing.listingStatus !== "sold" && listing.listingStatus !== "withdrawn"}
        summaryLabel={t("Sales Listings")}
        pendingRowIds={remove.pendingRowIds}
        emptyContent={emptyLabel}
      >
        {preset.toolbar ? <DataTableToolbar table={table} /> : null}
      </DataTable>
      <DeleteConfirmDialog {...remove.dialogProps} title={t("Delete Listing")} />
    </>
  );
};

export default VehicleSalesListingsTable;
