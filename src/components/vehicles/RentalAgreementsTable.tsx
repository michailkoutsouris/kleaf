import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { InvoiceIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableIconActionButton, rowActionsColumn } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableDateText,
  DataTablePlaceholder,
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
  RENTAL_PAYMENT_STATUS,
  RENTAL_STATUS,
  formatVehicleCurrency,
  formatVehicleDateTime,
} from "./vehicle-ui";
import { useVehicleLookup, vehicleColumns, vehicleListPreset } from "./vehicle-columns";
import { useRowDelete } from "@/hooks/use-row-delete";
import type { Customer } from "@/lib/storage";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

interface RentalAgreementsTableProps {
  rentals: RentalAgreementRecord[];
  vehicles: VehicleRecord[];
  customers: Customer[];
  onEdit: (rental: RentalAgreementRecord) => void;
  onClose: (rental: RentalAgreementRecord) => void;
  /** One vehicle's rentals on its own page: no vehicle columns or toolbar. */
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
  related = false,
  emptyLabel,
}: RentalAgreementsTableProps) => {
  const { currencyCode } = useOrganizationCurrency();
  const { toast } = useToast();
  const [actingId, setActingId] = useState<string | null>(null);
  const remove = useRowDelete<RentalAgreementRecord>(
    rentals,
    (rental) => deleteRentalAgreement(rental.publicId),
    { name: (rental) => rental.publicId },
  );
  const vehiclesByPublicId = useVehicleLookup(vehicles);
  const customersByPublicId = useMemo(() => {
    const map = new Map<string, Customer>();
    customers.forEach((customer) => map.set(customer.id, customer));
    return map;
  }, [customers]);

  // Completing a rental takes the return mileage and the final amount: only its own dialog reaches it.
  const options = useMemo(() => RENTAL_STATUS.options(["completed"]), []);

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
      // The toolbar's search reads the rental, its vehicle, plate and customer.
      ...vehicleColumns<RentalAgreementRecord>(vehiclesByPublicId, (rental) => [
        rental.publicId,
        rental.customerPublicId ? customersByPublicId.get(rental.customerPublicId)?.full_name : undefined,
      ]),
      {
        id: "customer",
        accessorFn: (row) =>
          (row.customerPublicId ? customersByPublicId.get(row.customerPublicId)?.full_name : undefined) ?? "",
        cell: ({ getValue }) => getValue<string>() || <DataTablePlaceholder />,
        meta: { label: t("Customer") },
      },
      {
        id: "pickupAt",
        accessorKey: "pickupAt",
        cell: ({ row }) => <DataTableDateText>{formatVehicleDateTime(row.original.pickupAt)}</DataTableDateText>,
        sortingFn: (a, b) => a.original.pickupAt.localeCompare(b.original.pickupAt),
        meta: { label: t("Pickup") },
      },
      {
        id: "expectedReturnAt",
        accessorKey: "expectedReturnAt",
        cell: ({ row }) =>
          row.original.expectedReturnAt ? (
            <DataTableDateText>{formatVehicleDateTime(row.original.expectedReturnAt)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        sortingFn: (a, b) => (a.original.expectedReturnAt ?? "").localeCompare(b.original.expectedReturnAt ?? ""),
        meta: { label: t("Expected Return") },
      },
      {
        id: "agreementStatus",
        accessorKey: "agreementStatus",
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
          options: RENTAL_PAYMENT_STATUS.options(),
        },
      },
      {
        id: "total",
        accessorKey: "totalAmount",
        cell: ({ row }) => (
          <DataTableAmountText>{formatVehicleCurrency(row.original.totalAmount ?? 0, currencyCode)}</DataTableAmountText>
        ),
        sortingFn: (a, b) => (a.original.totalAmount ?? 0) - (b.original.totalAmount ?? 0),
        meta: { label: t("Total Amount"), align: "right" },
      },
      rowActionsColumn<RentalAgreementRecord>(
        (rental) => {
          const closed = rental.agreementStatus === "completed" || rental.agreementStatus === "cancelled";
          return (
            <>
              {!closed ? (
                <DataTableIconActionButton aria-label={t("Send for invoicing")} onClick={() => onClose(rental)}>
                  <InvoiceIcon />
                </DataTableIconActionButton>
              ) : null}
              <DataTableIconActionButton aria-label={t("Edit")} onClick={() => onEdit(rental)} disabled={closed}>
                <PencilIcon />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => remove.ask(rental)}
                disabled={closed}
              >
                <TrashIcon />
              </DataTableIconActionButton>
            </>
          );
        },
        { buttons: 3 },
      ),
    ],
    [vehiclesByPublicId, customersByPublicId, actingId, options, onEdit, onClose, currencyCode, remove.ask],
  );

  const preset = vehicleListPreset(related, { paymentStatus: false });
  const table = useDataTable({
    data: rentals,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "pickupAt", desc: true }],
      columnVisibility: preset.columnVisibility,
    },
  });

  return (
    <>
      <DataTable
        table={table}
        // A completed or cancelled agreement is not edited any more.
        onRowClick={onEdit}
        rowClickable={(rental) => rental.agreementStatus !== "completed" && rental.agreementStatus !== "cancelled"}
        summaryLabel={t("Rental Agreements")}
        pendingRowIds={remove.pendingRowIds}
        emptyContent={emptyLabel}
      >
        {preset.toolbar ? <DataTableToolbar table={table} /> : null}
      </DataTable>
      <DeleteConfirmDialog {...remove.dialogProps} title={t("Delete Rental")} />
    </>
  );
};

export default RentalAgreementsTable;
