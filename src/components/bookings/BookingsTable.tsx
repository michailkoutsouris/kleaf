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
import { formatMoney } from "@/shared/currency";
import { Badge } from "@/components/ui/badge";
import { BOOKING_PLATFORM, DEFAULT_BOOKING_PLATFORM } from "@/components/bookings/booking-ui";
import { PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { businessDate, formatDate } from "@/lib/formats";
import { deleteBooking, type Booking } from "@/lib/storage";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useTouristTaxLabel } from "@/hooks/use-tourist-tax-label";
import { t } from "@/lib/i18n";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";

// Helper function to safely parse and format date strings. Accepts `unknown`
// so a transient local-first projection that briefly carries a non-string
// date (Date object, timestamp, null, undefined) cannot throw the entire
// bookings table into the AppErrorBoundary "Unable to load this section"
// state — repro path observed once during the 2026-05-14 live validation,
// hardened here so a single malformed row no longer tears down the page.
const parseDateString = (dateStr: unknown): string | null => {
  if (typeof dateStr !== "string") {
    if (dateStr instanceof Date && !Number.isNaN(dateStr.getTime())) {
      return businessDate(dateStr);
    }
    return null;
  }
  if (!dateStr || !dateStr.trim()) {
    return null;
  }
  try {
    // Extract just the date part (YYYY-MM-DD) from any format
    const match = dateStr.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      return match[0];
    }
    return null;
  } catch (e) {
    return null;
  }
};

interface BookingsTableProps {
  bookings: Booking[];
  onEdit: (booking: Booking) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const BookingsTable = ({ bookings, onEdit, filterRequest }: BookingsTableProps) => {
  const touristTaxLabel = useTouristTaxLabel();
  const remove = useRowDelete<Booking>(bookings, (booking) => deleteBooking(booking.id), {
    rowId: (booking) => String(booking.id),
    name: (booking) => `${t("Booking ID")}: ${booking.id}`,
  });

  const formatDateValue = (value: unknown) => {
    const parsed = parseDateString(value);
    return parsed
      ? formatDate(new Date(`${parsed}T00:00:00`))
      : t("Not Available");
  };

  const columns = useMemo<ColumnDef<Booking>[]>(() => {
    const listings = [
      ...new Set(bookings.map((booking) => booking.property_name).filter(Boolean)),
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
            booking.property_name,
            booking.id,
            booking.platform_booking_id,
            booking.platform_confirmation_code,
            booking.guest_name,
            booking.guest_tax_id,
            booking.platform,
            formatDateValue(booking.check_in_date),
            formatDateValue(booking.check_out_date),
            booking.num_nights,
            booking.num_guests,
          ],
          searchAmounts: (booking) => [
            booking.total_price,
            booking.tourist_tax,
            booking.net_amount,
            booking.guest_service_fee,
            booking.host_service_fee,
            booking.gross_revenue,
          ],
        },
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: "listing",
        accessorFn: (booking) => booking.property_name || "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Listing Name")} />
        ),
        cell: ({ row }) =>
          row.original.property_name ? (
            <DataTablePrimaryText>{row.original.property_name}</DataTablePrimaryText>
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
        accessorFn: (booking) => booking.guest_name || "",
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.guest_name}</DataTablePrimaryText>
        ),
        meta: { label: t("Guest Name") },
      },
      {
        id: "checkIn",
        accessorFn: (booking) => parseDateString(booking.check_in_date) || "",
        cell: ({ row }) =>
          parseDateString(row.original.check_in_date) ? (
            <DataTableDateText>
              {formatDateValue(row.original.check_in_date)}
            </DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Check-in") },
      },
      {
        id: "checkOut",
        accessorFn: (booking) => parseDateString(booking.check_out_date) || "",
        cell: ({ row }) =>
          parseDateString(row.original.check_out_date) ? (
            <DataTableDateText>
              {formatDateValue(row.original.check_out_date)}
            </DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Check-out") },
      },
      {
        id: "nights",
        accessorFn: (booking) => booking.num_nights || 0,
        cell: ({ row }) =>
          row.original.num_nights ? (
            <DataTableNumericText>{row.original.num_nights}</DataTableNumericText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Nights"), align: "right" },
      },
      ...[
        ["total", "total_price", t("Total Paid by Guest")],
        ["tax", "tourist_tax", touristTaxLabel],
        ["net", "net_amount", t("Host Earnings")],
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
  }, [bookings, onEdit, touristTaxLabel]);

  const table = useDataTable({
    data: bookings,
    columns,
    getRowId: (row, index) => (row.id ? String(row.id) : `booking-${index}`),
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

// Test-only export of the date hardening helper used by the search filter.
// Keeps the production surface tight while letting BookingsTable.parse-date.test.ts
// assert the regression behavior added for the 2026-05-15 accommodation
// transient error-boundary hardening.
export { parseDateString as __parseDateStringForTest };
