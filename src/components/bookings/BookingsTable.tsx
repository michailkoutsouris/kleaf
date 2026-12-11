import { useMemo } from "react";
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
import { Badge } from "@/components/ui/badge";
import { BOOKING_PLATFORM, DEFAULT_BOOKING_PLATFORM } from "@/components/bookings/booking-ui";
import { PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { formatDate, formatMoney } from "@/lib/formats";
import { deleteBooking, type Booking } from "@/lib/storage";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useTouristTaxLabel } from "@/hooks/use-tourist-tax-label";
import { t, useLanguage } from "@/lib/i18n";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";

/** The YYYY-MM-DD date of a stored booking date, or null when there is none. */
const parseDateString = (value: string | null | undefined): string | null =>
  value?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;

interface BookingsTableProps {
  bookings: Booking[];
  onEdit: (booking: Booking) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const BookingsTable = ({ bookings, onEdit, filterRequest }: BookingsTableProps) => {
  const language = useLanguage();
  const touristTaxLabel = useTouristTaxLabel();
  const remove = useRowDelete<Booking>(bookings, (booking) => deleteBooking(booking.id), {
    rowId: (booking) => String(booking.id),
    name: (booking) => `${t("Booking ID")}: ${booking.id}`,
  });

  const formatDateValue = (value: string | null | undefined) => {
    const parsed = parseDateString(value);
    return parsed
      ? formatDate(new Date(`${parsed}T00:00:00`))
      : t("Not Available");
  };

  const columns = useMemo<ColumnDef<Booking>[]>(() => {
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
            booking.platformConfirmationCode,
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
        accessorFn: (booking) => parseDateString(booking.checkInDate) || "",
        cell: ({ row }) =>
          parseDateString(row.original.checkInDate) ? (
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
        accessorFn: (booking) => parseDateString(booking.checkOutDate) || "",
        cell: ({ row }) =>
          parseDateString(row.original.checkOutDate) ? (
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
          <Badge tone="neutral" icon={null} className="capitalize">
            {BOOKING_PLATFORM.label(row.original.platform || DEFAULT_BOOKING_PLATFORM)}
          </Badge>
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Platform"),
          variant: "multiSelect",
          options: platforms,
        },
      },
    ];

    defs.push(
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
              onClick={() => remove.ask(row)}
              aria-label={t("Delete Booking")}
            >
              <TrashIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 2 },
      ),
    );

    return defs;
  }, [bookings, onEdit, touristTaxLabel, language]);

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
        summaryLabel={t("items")}
        emptyContent={t("No bookings match your search")}
        pendingRowIds={remove.pendingRowIds}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t("Delete Booking")}
        description={t("This booking will be permanently deleted.")}
      />

    </>
  );
};

export default BookingsTable;
