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
  deleteRentalAgreement,
  updateRentalAgreementStatus,
  type RentalAgreementRecord,
  type RentalAgreementStatus,
  type VehicleRecord,
} from "@/lib/vehicles-storage";
import {
  RENTAL_PAYMENT_STATUS_LABELS,
  RENTAL_STATUS_LABELS,
  RENTAL_STATUS_TONES,
  formatVehicleCurrency,
  formatVehicleDateTime,
  formatVehicleHeadline,
  statusOptions,
} from "./vehicle-ui";
import { useRowDelete } from "./use-row-delete";
import type { Customer } from "@/lib/storage";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

interface RentalAgreementsTableProps {
  rentals: RentalAgreementRecord[];
  vehicles: VehicleRecord[];
  customers: Customer[];
  onEdit: (rental: RentalAgreementRecord) => void;
  onClose: (rental: RentalAgreementRecord) => void;
  onChanged?: () => void;
  /** One vehicle's rentals on its own page: no vehicle columns, toolbar or pager. */
  related?: boolean;
  /** The line shown when there are no rows (a related list). */
  emptyLabel?: string;
}

const RentalAgreementsTable = ({
  rentals,
  vehicles,
  customers,
  onEdit,
  onClose,
  onChanged,
  related = false,
  emptyLabel,
}: RentalAgreementsTableProps) => {
  const { currencyCode } = useOrganizationCurrency();
  const { toast } = useToast();
  const [actingId, setActingId] = useState<string | null>(null);
  const remove = useRowDelete<RentalAgreementRecord>((rental) => deleteRentalAgreement(rental.publicId), onChanged);

  const vehiclesByPublicId = useMemo(() => {
    const map = new Map<string, VehicleRecord>();
    vehicles.forEach((vehicle) => map.set(vehicle.publicId, vehicle));
    return map;
  }, [vehicles]);
  const customersByPublicId = useMemo(() => {
    const map = new Map<string, Customer>();
    customers.forEach((customer) => map.set(customer.id, customer));
    return map;
  }, [customers]);

  // Completing a rental takes the return mileage and the final amount: only its own dialog reaches it.
  const options = useMemo(() => statusOptions(RENTAL_STATUS_LABELS, RENTAL_STATUS_TONES, ["completed"]), []);

  const runStatusChange = async (rental: RentalAgreementRecord, next: RentalAgreementStatus) => {
    if (next === rental.agreementStatus) return;
    if (next === "completed") {
      onClose(rental);
      return;
    }
    setActingId(rental.publicId);
    try {
      await updateRentalAgreementStatus(rental.publicId, next);
      toast({ title: t("Changes saved"), description: t("Your updates have been saved."), actions: [toastLinks.vehicleTab("rentals")] });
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

  const columns = useMemo<ColumnDef<RentalAgreementRecord>[]>(
    () => [
      {
        id: "vehicle",
        accessorFn: (row) => {
          const vehicle = row.vehiclePublicId ? vehiclesByPublicId.get(row.vehiclePublicId) : undefined;
          return vehicle ? formatVehicleHeadline(vehicle) : "";
        },
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Vehicle")} />,
        cell: ({ getValue }) =>
          getValue<string>() ? (
            <DataTablePrimaryText>{getValue<string>()}</DataTablePrimaryText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        // The toolbar's search reads the rental, its vehicle, plate and customer.
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLowerCase();
          if (!term) return true;
          const rental = row.original;
          const vehicle = rental.vehiclePublicId ? vehiclesByPublicId.get(rental.vehiclePublicId) : undefined;
          const customer = rental.customerPublicId ? customersByPublicId.get(rental.customerPublicId) : undefined;
          return [rental.publicId, vehicle ? formatVehicleHeadline(vehicle) : "", vehicle?.licensePlate, customer?.full_name]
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
        id: "customer",
        accessorFn: (row) =>
          (row.customerPublicId ? customersByPublicId.get(row.customerPublicId)?.full_name : undefined) ?? "",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Customer")} />,
        cell: ({ getValue }) => getValue<string>() || <DataTablePlaceholder>—</DataTablePlaceholder>,
        meta: { label: t("Customer") },
      },
      {
        id: "pickupAt",
        accessorKey: "pickupAt",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Pickup")} />,
        cell: ({ row }) => <DataTableDateText>{formatVehicleDateTime(row.original.pickupAt)}</DataTableDateText>,
        sortingFn: (a, b) => a.original.pickupAt.localeCompare(b.original.pickupAt),
        meta: { label: t("Pickup") },
      },
      {
        id: "expectedReturnAt",
        accessorKey: "expectedReturnAt",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Expected Return")} />,
        cell: ({ row }) =>
          row.original.expectedReturnAt ? (
            <DataTableDateText>{formatVehicleDateTime(row.original.expectedReturnAt)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        sortingFn: (a, b) => (a.original.expectedReturnAt ?? "").localeCompare(b.original.expectedReturnAt ?? ""),
        meta: { label: t("Expected Return") },
      },
      {
        id: "agreementStatus",
        accessorKey: "agreementStatus",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Status")} />,
        cell: ({ row }) => (
          <StatusSelect
            label={t("Status")}
            value={row.original.agreementStatus}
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
        // Filter only: the payment status has no column of its own.
        id: "paymentStatus",
        accessorKey: "paymentStatus",
        header: () => null,
        cell: () => null,
        enableSorting: false,
        enableHiding: false,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Payment Status"),
          variant: "multiSelect",
          options: (Object.keys(RENTAL_PAYMENT_STATUS_LABELS) as Array<keyof typeof RENTAL_PAYMENT_STATUS_LABELS>).map(
            (value) => ({ value, label: t(RENTAL_PAYMENT_STATUS_LABELS[value]) }),
          ),
        },
      },
      {
        id: "total",
        accessorKey: "totalAmount",
        header: ({ column }) => (
          <div className="text-right">
            <DataTableColumnHeader column={column} label={t("Total Amount")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>{formatVehicleCurrency(row.original.totalAmount ?? 0, currencyCode)}</DataTableAmountText>
          </div>
        ),
        sortingFn: (a, b) => (a.original.totalAmount ?? 0) - (b.original.totalAmount ?? 0),
        meta: { label: t("Total Amount") },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const rental = row.original;
          const closed = rental.agreementStatus === "completed" || rental.agreementStatus === "cancelled";
          return (
            <DataTableRowActions>
              {!closed ? (
                <DataTableIconActionButton aria-label={t("Send for invoicing")} onClick={() => onClose(rental)}>
                  <InvoiceIcon className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              <DataTableIconActionButton aria-label={t("Edit")} onClick={() => onEdit(rental)} disabled={closed}>
                <PencilIcon className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => remove.ask(rental)}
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
    [vehiclesByPublicId, customersByPublicId, actingId, options, onEdit, onClose, currencyCode, remove.ask],
  );

  const table = useReactTable({
    data: rentals,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "pickupAt", desc: true }],
      columnVisibility: related
        ? { paymentStatus: false, vehicle: false, licensePlate: false }
        : { paymentStatus: false },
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
        // A completed or cancelled agreement is not edited any more.
        onRowClick={onEdit}
        rowClickable={(rental) => rental.agreementStatus !== "completed" && rental.agreementStatus !== "cancelled"}
        summaryLabel={t("Rental Agreements")}
        hidePagination={related}
        pendingRowIds={remove.pendingRowIds}
        emptyContent={emptyLabel}
      >
        {related ? null : <DataTableToolbar table={table} />}
      </DataTable>
      <DeleteConfirmDialog
        open={Boolean(remove.pending)}
        onCancel={remove.cancel}
        title={t("Delete Rental")}
        description={t("This action cannot be undone.")}
        itemName={remove.pending?.publicId}
        onConfirm={remove.confirm}
        isLoading={remove.deleting}
      />
    </>
  );
};

export default RentalAgreementsTable;
