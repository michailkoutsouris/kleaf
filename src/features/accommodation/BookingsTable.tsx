import type { TileFilters } from "@/components/ui/data-table/tile-filters";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { VocabularyBadge } from "@/components/ui/badge";
import { BOOKING_PLATFORM, BOOKING_STATUS, DEFAULT_BOOKING_PLATFORM } from "./booking-ui";
import { PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { dateValueOf, formatDate, formatMoney, parseDateValue, useDisplayMemo } from "@/lib/formats";
import { deleteBooking, type Booking } from "./bookings-storage";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useTouristTaxLabel } from "./use-tourist-tax-label";
import { labelValue, t } from "@/lib/i18n";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";


/** The filters a metric tile opens this table with (useTileFilters). */
export const BOOKING_FILTERS = {
  confirmed: [{ id: "bookingStatus", value: ["confirmed"] }],
} satisfies Record<string, TileFilters>;

interface BookingsTableProps {
  bookings: Booking[];
  onEdit: (booking: Booking) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const BookingsTable = ({ bookings, onEdit, filterRequest }: BookingsTableProps) => {
  const touristTaxLabel = useTouristTaxLabel();
  const remove = useRowDelete<Booking>(bookings, (booking, options) => deleteBooking(booking.id, options), {
    rowId: (booking) => booking.id,
    name: (booking) => labelValue(t("Booking ID"), booking.id),
  });
  const askDelete = remove.ask;

  const formatDateValue = (value: string | null | undefined) => {
    const date = parseDateValue(dateValueOf(value));
    return date ? formatDate(date) : t("Not Available");
  };

  const columns = useDisplayMemo<ColumnDef<Booking>[]>(() => {
    const listings = [
      ...new Set(bookings.map((booking) => booking.propertyName).filter(Boolean)),
    ]
      .sort()
      .map((name) => ({ value: name!, label: name! }));
    const platforms = [
      ...new Set(bookings.map((booking) => booking.platform).filter(Boolean)),
    ]
      .sort()
      .map((platform) => ({ value: platform!, label: BOOKING_PLATFORM.label(platform) }));

    const defs: ColumnDef<Booking>[] = [
      {
        id: "search",
        accessorFn: (booking) => booking.id,
        meta: {
          label: t("Search"),
          variant: "text",
          placeholder: t(
            "Search bookings (guest, listing, booking ID, dates, etc.)",
          ),
          search: (booking) => [
            booking.propertyName,
            booking.id,
            booking.platformBookingId,
            booking.guestName,
            booking.guestTaxId,
            booking.platform,
            formatDateValue(booking.checkInDate),
            formatDateValue(booking.checkOutDate),
            booking.numNights,
            booking.numGuests,
          ],
          searchAmounts: (booking) => [
            booking.totalPrice,
            booking.touristTax,
            booking.netAmount,
            booking.guestServiceFee,
            booking.hostServiceFee,
            booking.grossRevenue,
          ],
        },
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: "listing",
        accessorFn: (booking) => booking.propertyName || "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Listing Name")} />
        ),
        cell: ({ row }) =>
          row.original.propertyName ? (
            <DataTablePrimaryText>{row.original.propertyName}</DataTablePrimaryText>
          ) : (
            <DataTablePlaceholder />
          ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Listing"),
          variant: "multiSelect",
          options: listings,
        },
      },
      {
        id: "id",
        accessorKey: "id",
        cell: ({ row }) => (
          <DataTableCodeText className="text-foreground">
            {row.original.id}
          </DataTableCodeText>
        ),
        meta: { label: t("Booking ID") },
      },
      {
        id: "guest",
        accessorFn: (booking) => booking.guestName || "",
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.guestName}</DataTablePrimaryText>
        ),
        meta: { label: t("Guest Name") },
      },
      {
        id: "checkIn",
        accessorFn: (booking) => dateValueOf(booking.checkInDate) || "",
        cell: ({ row }) =>
          dateValueOf(row.original.checkInDate) ? (
            <DataTableDateText>
              {formatDateValue(row.original.checkInDate)}
            </DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Check-in") },
      },
      {
        id: "checkOut",
        accessorFn: (booking) => dateValueOf(booking.checkOutDate) || "",
        cell: ({ row }) =>
          dateValueOf(row.original.checkOutDate) ? (
            <DataTableDateText>
              {formatDateValue(row.original.checkOutDate)}
            </DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Check-out") },
      },
      {
        id: "nights",
        accessorFn: (booking) => booking.numNights || 0,
        cell: ({ row }) =>
          row.original.numNights ? (
            <DataTableNumericText>{row.original.numNights}</DataTableNumericText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Nights"), align: "right" },
      },
      ...[
        ["total", "totalPrice", t("Total Paid by Guest")],
        ["tax", "touristTax", touristTaxLabel],
        ["net", "netAmount", t("Host Earnings")],
      ].map(([id, key, label]) => ({
        id,
        accessorFn: (booking: Booking) => Number(booking[key as keyof Booking] || 0),
        cell: ({ row }) => (
          <DataTableAmountText>
            {formatMoney(Number(row.original[key as keyof Booking] || 0), row.original.currency)}
          </DataTableAmountText>
        ),
        meta: { label, align: "right" },
      })) as ColumnDef<Booking>[],
      {
        id: "platform",
        accessorFn: (booking) => booking.platform || DEFAULT_BOOKING_PLATFORM,
        cell: ({ row }) => (
          <VocabularyBadge vocabulary={BOOKING_PLATFORM} value={row.original.platform || DEFAULT_BOOKING_PLATFORM} />
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Platform"),
          variant: "multiSelect",
          options: platforms,
        },
      },
      {
        id: "bookingStatus",
        accessorFn: (booking) => booking.bookingStatus,
        cell: ({ row }) => <VocabularyBadge vocabulary={BOOKING_STATUS} value={row.original.bookingStatus} />,
        filterFn: arrIncludesExact,
        meta: { label: t("Status"), variant: "multiSelect", options: BOOKING_STATUS.options() },
      },
      rowActionsColumn<Booking>(
        (row) => (
          <>
            <IconActionButton
              onClick={() => onEdit(row)}
              aria-label={t("Edit Booking")}
            >
              <PencilIcon />
            </IconActionButton>
            <IconActionButton
              tone="danger"
              onClick={() => askDelete(row)}
              aria-label={t("Delete Booking")}
            >
              <TrashIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 2 },
      ),
    ];

    return defs;
  }, [bookings, onEdit, touristTaxLabel, askDelete]);

  const table = useDataTable({
    data: bookings,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      columnVisibility: { search: false },
    },
  });

  return (
    <>
      <DataTable
        table={table}
        onRowClick={onEdit}
        filterRequest={filterRequest}
        emptyContent={t("No bookings match your search")}
        pendingRowIds={remove.pendingRowIds}
      >
        <DataTableToolbar table={table} exportName="bookings" />
      </DataTable>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t("Delete Booking")}
      />

    </>
  );
};

export default BookingsTable;
