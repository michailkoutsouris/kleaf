import { useEffect, useMemo, useState } from "react";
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
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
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
import { businessDate, formatDate, isDiscreet } from "@/lib/formats";
import { deleteBooking, type Booking } from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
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
  onUpdate: () => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const BookingsTable = ({ bookings, onEdit, onUpdate, filterRequest }: BookingsTableProps) => {
  const { toast } = useToast();
  const touristTaxLabel = useTouristTaxLabel();
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    bookingId: string | number | null;
    displayId: string | null;
  }>({ open: false, bookingId: null, displayId: null });
  const [isDeleting, setIsDeleting] = useState(false);
  // The row being deleted steps back at once and stays so until the list is
  // read again without it; a refusal brings it back.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setPendingRowIds(new Set()), [bookings]);

  const handleDeleteClick = (id: string | number, booking: Booking) => {
    const displayId = booking.id || String(id);
    setDeleteDialog({ open: true, bookingId: id, displayId });
  };

  const handleDeleteConfirm = async () => {
    if (!deleteDialog.bookingId) return;

    setIsDeleting(true);
    setPendingRowIds(new Set([String(deleteDialog.bookingId)]));
    try {
      await deleteBooking(deleteDialog.bookingId);
      toast({
        title: t("Booking deleted"),
        description: t("The booking has been removed successfully."),
        actions: [toastLinks.history()],
      });
      setDeleteDialog({ open: false, bookingId: null, displayId: null });
      onUpdate();
    } catch (error) {
      console.error("Error deleting booking:", error);
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to delete booking. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeleteCancel = () => {
    setDeleteDialog({ open: false, bookingId: null, displayId: null });
  };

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
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "");
          if (!term) return true;
          const booking = row.original;
          try {
            const normalized = term.toLowerCase();
            if (/^\d+\.?\d*$/.test(term)) {
              // Discreet mode: a search by amount would tell the amounts it hides.
              if (isDiscreet()) return [booking.num_nights, booking.num_guests].some((count) => String(count ?? "").includes(term));
              if (term.includes(".")) {
                return [
                  booking.total_price,
                  booking.tourist_tax,
                  booking.net_amount,
                  booking.guest_service_fee,
                  booking.host_service_fee,
                  booking.gross_revenue,
                ].some((amount) =>
                  Number(amount || 0).toFixed(2).includes(term),
                );
              }
              return [
                Math.floor(Number(booking.total_price || 0)),
                Math.floor(Number(booking.tourist_tax || 0)),
                Math.floor(Number(booking.net_amount || 0)),
                booking.num_nights,
                booking.num_guests,
              ].some((amount) => String(amount ?? "").includes(term));
            }
            return [
              booking.property_name,
              booking.id,
              booking.platform_booking_id,
              booking.platform_confirmation_code,
              booking.guest_name,
              booking.guest_tax_id,
              booking.platform,
              formatDateValue(booking.check_in_date),
              formatDateValue(booking.check_out_date),
            ].some((field) =>
              String(field ?? "").toLowerCase().includes(normalized),
            );
          } catch (error) {
            console.warn(
              "[BookingsTable] Skipping malformed row during search:",
              booking?.id,
              error,
            );
            return false;
          }
        },
        meta: {
          label: t("Search"),
          variant: "text",
          placeholder: t(
            "Search bookings (guest, listing, booking ID, dates, etc.)",
          ),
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
            <DataTablePlaceholder>{t("No data")}</DataTablePlaceholder>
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
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Booking ID")} />
        ),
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
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Guest Name")} />
        ),
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.guest_name}</DataTablePrimaryText>
        ),
        meta: { label: t("Guest Name") },
      },
      {
        id: "checkIn",
        accessorFn: (booking) => parseDateString(booking.check_in_date) || "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Check-in")} />
        ),
        cell: ({ row }) =>
          parseDateString(row.original.check_in_date) ? (
            <DataTableDateText>
              {formatDateValue(row.original.check_in_date)}
            </DataTableDateText>
          ) : (
            <DataTablePlaceholder>{t("Not Available")}</DataTablePlaceholder>
          ),
        meta: { label: t("Check-in") },
      },
      {
        id: "checkOut",
        accessorFn: (booking) => parseDateString(booking.check_out_date) || "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Check-out")} />
        ),
        cell: ({ row }) =>
          parseDateString(row.original.check_out_date) ? (
            <DataTableDateText>
              {formatDateValue(row.original.check_out_date)}
            </DataTableDateText>
          ) : (
            <DataTablePlaceholder>{t("Not Available")}</DataTablePlaceholder>
          ),
        meta: { label: t("Check-out") },
      },
      {
        id: "nights",
        accessorFn: (booking) => booking.num_nights || 0,
        header: ({ column }) => (
          <div className="flex justify-center">
            <DataTableColumnHeader column={column} label={t("Nights")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-center">
            {row.original.num_nights ? (
              <DataTableNumericText>{row.original.num_nights}</DataTableNumericText>
            ) : (
              <DataTablePlaceholder>{t("No data")}</DataTablePlaceholder>
            )}
          </div>
        ),
        meta: { label: t("Nights") },
      },
      ...[
        ["total", "total_price", t("Total Paid by Guest")],
        ["tax", "tourist_tax", touristTaxLabel],
        ["net", "net_amount", t("Host Earnings")],
      ].map(([id, key, label]) => ({
        id,
        accessorFn: (booking: Booking) => Number(booking[key as keyof Booking] || 0),
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={label} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>
              {formatMoney(Number(row.original[key as keyof Booking] || 0), row.original.currency)}
            </DataTableAmountText>
          </div>
        ),
        meta: { label },
      })) as ColumnDef<Booking>[],
      {
        id: "platform",
        accessorFn: (booking) => booking.platform || DEFAULT_BOOKING_PLATFORM,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Platform")} />
        ),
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

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => (
        <DataTableRowActions>
          <DataTableIconActionButton
            onClick={() => onEdit(row.original)}
            aria-label={t("Edit Booking")}
          >
            <PencilIcon />
          </DataTableIconActionButton>
          <DataTableIconActionButton
            tone="danger"
            onClick={() => handleDeleteClick(row.original.id, row.original)}
            aria-label={t("Delete Booking")}
          >
            <TrashIcon />
          </DataTableIconActionButton>
        </DataTableRowActions>
      ),
      enableSorting: false,
      enableHiding: false,
      size: 88,
    });

    return defs;
  }, [bookings, onEdit, touristTaxLabel]);

  const table = useReactTable({
    data: bookings,
    columns,
    getRowId: (row, index) => (row.id ? String(row.id) : `booking-${index}`),
    initialState: {
      columnVisibility: { search: false },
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
        table={table}
        onRowClick={onEdit}
        filterRequest={filterRequest}
        summaryLabel={t("items")}
        emptyContent={t("No bookings match your search")}
        pendingRowIds={pendingRowIds}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        open={deleteDialog.open}
        title={t("Delete Booking")}
        description={t("This booking will be permanently deleted.")}
        itemName={
          deleteDialog.displayId ? `${t("Booking ID")}: ${deleteDialog.displayId}` : ""
        }
        onConfirm={handleDeleteConfirm}
        onCancel={handleDeleteCancel}
        isLoading={isDeleting}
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
