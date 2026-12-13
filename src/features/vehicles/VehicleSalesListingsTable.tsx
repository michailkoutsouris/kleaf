import type { TileFilters } from "@/components/ui/data-table/tile-filters";
import { formatDate, formatMoney, RECORD_DATE, useDisplayMemo } from "@/lib/formats";
import { CLOSED_LISTING_STATUSES, LISTING_MACHINE } from "@/shared/vocabularies";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { InvoiceIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { relatedListPreset } from "@/components/ui/data-table/related";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DataTableAmountText, DataTableDateText, DataTablePlaceholder } from "@/components/ui/data-table-content";
import { StatusSelect } from "@/components/ui/status-select";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import {
  deleteVehicleSalesListing,
  updateVehicleSalesListingStatus,
  type VehicleRecord,
  type VehicleSalesListingRecord,
} from "./vehicles-storage";
import {
  LISTING_STATUS,
} from "./vehicle-ui";
import { useVehicleLookup, vehicleColumns, VEHICLE_COLUMNS } from "./vehicle-columns";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { useStatusChange } from "@/hooks/use-status-change";
import { RECORD_WORDING } from "@/lib/record-wording";

const listingId = (listing: VehicleSalesListingRecord) => listing.publicId;
const listingStatus = (listing: VehicleSalesListingRecord) => listing.listingStatus;

/** The filters a metric tile opens this table with (useTileFilters). */
export const LISTING_FILTERS = {
  available: [{ id: "listingStatus", value: ["available"] }],
} satisfies Record<string, TileFilters>;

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
  const { currencyCode } = useBusinessCurrency();
  const remove = useRowDelete<VehicleSalesListingRecord>(
    listings,
    (listing, options) => deleteVehicleSalesListing(listing.publicId, options),
    { kind: "vehicle_sales_listing", name: (listing) => listing.publicId },
  );
  const askDelete = remove.ask;
  const vehiclesByPublicId = useVehicleLookup(vehicles);


  // A sale takes the buyer, the price and the payment: only its own dialog (the row's Mark sold) reaches "Sold".
  const { actingId, options: optionsFor, change: runStatusChange } = useStatusChange({
    rowId: listingId,
    status: listingStatus,
    vocabulary: LISTING_STATUS,
    machine: LISTING_MACHINE,
    save: updateVehicleSalesListingStatus,
    saved: () => ({ title: t("Changes saved"), description: t("Your updates have been saved."), actions: [toastLinks.vehicleTab("listings")] }),
  });

  const columns = useDisplayMemo<ColumnDef<VehicleSalesListingRecord>[]>(
    () => [
      // The toolbar's search reads the listing, its description and its vehicle.
      ...vehicleColumns<VehicleSalesListingRecord>(vehiclesByPublicId, {
        fields: (listing) => [listing.publicId, listing.description],
        placeholder: t(RECORD_WORDING.vehicle_sales_listing.search),
      }),
      {
        id: "listedAt",
        accessorKey: "listedAt",
        cell: ({ row }) =>
          row.original.listedAt ? (
            <DataTableDateText>{formatDate(row.original.listedAt, RECORD_DATE)}</DataTableDateText>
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
            options={optionsFor(row.original)}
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
            <DataTableAmountText>{formatMoney(row.original.acquisitionCost, currencyCode)}</DataTableAmountText>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
        meta: { label: t("Acquisition cost"), align: "right", money: true },
      },
      {
        id: "askingPrice",
        accessorKey: "askingPrice",
        cell: ({ row }) =>
          typeof row.original.askingPrice === "number" ? (
            <DataTableAmountText>{formatMoney(row.original.askingPrice, currencyCode)}</DataTableAmountText>
          ) : (
            <DataTablePlaceholder />
          ),
        sortingFn: (a, b) => (a.original.askingPrice ?? 0) - (b.original.askingPrice ?? 0),
        meta: { label: t("Asking price"), align: "right", money: true },
      },
      rowActionsColumn<VehicleSalesListingRecord>(
        (listing) => {
          const closed = CLOSED_LISTING_STATUSES.includes(listing.listingStatus);
          return (
            <>
              {!closed ? (
                <IconActionButton aria-label={t("Mark as sold")} onClick={() => onMarkSold(listing)}>
                  <InvoiceIcon />
                </IconActionButton>
              ) : null}
              <IconActionButton aria-label={t(RECORD_WORDING.vehicle_sales_listing.edit)} onClick={() => onEdit(listing)} disabled={closed}>
                <PencilIcon />
              </IconActionButton>
              <IconActionButton
                aria-label={t(RECORD_WORDING.vehicle_sales_listing.delete)}
                tone="danger"
                onClick={() => askDelete(listing)}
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
    [vehiclesByPublicId, actingId, onEdit, onMarkSold, currencyCode, optionsFor, runStatusChange, askDelete],
  );

  const preset = relatedListPreset(related, VEHICLE_COLUMNS, { acquisitionCost: false });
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
        pendingRowIds={remove.pendingRowIds}
        emptyContent={emptyLabel}
      >
        {preset.toolbar ? <DataTableToolbar table={table} exportName="vehicle-listings" /> : null}
      </DataTable>
      <DeleteConfirmDialog {...remove.dialogProps} title={t(RECORD_WORDING.vehicle_sales_listing.delete)} />
    </>
  );
};

export default VehicleSalesListingsTable;
