import { useMemo, useState } from "react";
import { formatDate, formatMoney, RECORD_DATE_TIME, useDisplayMemo } from "@/lib/formats";
import { statusesOutOfReach } from "@/shared/vocabulary";
import { RENTAL_MACHINE, RENTAL_STATUSES } from "@/shared/vocabularies";
import type { ColumnDef } from "@tanstack/react-table";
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
  DataTableDateText,
  DataTablePlaceholder,
} from "@/components/ui/data-table-content";
import { StatusSelect } from "@/components/ui/status-select";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import {
  deleteRentalAgreement,
  updateRentalAgreementStatus,
  type RentalAgreementRecord,
  type RentalAgreementStatus,
  type VehicleRecord,
} from "./vehicles-storage";
import {
  RENTAL_PAYMENT_STATUS,
  RENTAL_STATUS,
} from "./vehicle-ui";
import { useVehicleLookup, vehicleColumns, vehicleListPreset } from "./vehicle-columns";
import { useRowDelete } from "@/hooks/use-row-delete";
import type { Customer } from "@/features/customers/customers-storage";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { customerDisplayName } from "@/shared/customer-name";
import { errorToast } from "@/lib/errors";
import { useEventCallback } from "@/hooks/use-event-callback";

// Completing a rental takes the return mileage and the final amount: only its own dialog reaches it.
const optionsFor = (from: RentalAgreementStatus) =>
  RENTAL_STATUS.options(statusesOutOfReach(RENTAL_MACHINE, RENTAL_STATUSES.values, from));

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
  const [actingId, setActingId] = useState<string | null>(null);
  const remove = useRowDelete<RentalAgreementRecord>(
    rentals,
    (rental, options) => deleteRentalAgreement(rental.publicId, options),
    { name: (rental) => rental.publicId },
  );
  const askDelete = remove.ask;
  const vehiclesByPublicId = useVehicleLookup(vehicles);
  const customerNames = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customerDisplayName(customer)])),
    [customers],
  );


  const runStatusChange = useEventCallback(async (rental: RentalAgreementRecord, next: RentalAgreementStatus) => {
    if (next === rental.agreementStatus) return;
    if (next === "completed") {
      onClose(rental);
      return;
    }
    setActingId(rental.publicId);
    try {
      await updateRentalAgreementStatus(rental, next);
      toast({ title: t("Changes saved"), description: t("Your updates have been saved."), actions: [toastLinks.vehicleTab("rentals")] });
    } catch (error) {
      errorToast(t("Couldn't save changes"), error, "Failed to update item");
    } finally {
      setActingId(null);
    }
  });

  const columns = useDisplayMemo<ColumnDef<RentalAgreementRecord>[]>(
    () => [
      // The toolbar's search reads the rental, its vehicle, plate and customer.
      ...vehicleColumns<RentalAgreementRecord>(vehiclesByPublicId, (rental) => [
        rental.publicId,
        rental.customerId ? customerNames.get(rental.customerId) : undefined,
      ]),
      {
        id: "customer",
        accessorFn: (row) =>
          (row.customerId ? customerNames.get(row.customerId) : undefined) ?? "",
        cell: ({ getValue }) => getValue<string>() || <DataTablePlaceholder />,
        meta: { label: t("Customer") },
      },
      {
        id: "pickupAt",
        accessorKey: "pickupAt",
        cell: ({ row }) => <DataTableDateText>{formatDate(row.original.pickupAt, RECORD_DATE_TIME)}</DataTableDateText>,
        sortingFn: (a, b) => a.original.pickupAt.localeCompare(b.original.pickupAt),
        meta: { label: t("Pickup") },
      },
      {
        id: "expectedReturnAt",
        accessorKey: "expectedReturnAt",
        cell: ({ row }) =>
          row.original.expectedReturnAt ? (
            <DataTableDateText>{formatDate(row.original.expectedReturnAt, RECORD_DATE_TIME)}</DataTableDateText>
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
            options={optionsFor(row.original.agreementStatus)}
            disabled={actingId === row.original.publicId}
            onChange={(next) => void runStatusChange(row.original, next)}
          />
        ),
        enableSorting: false,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: RENTAL_STATUS.options().map(({ value, label }) => ({ value, label })),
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
          label: t("Payment status"),
          variant: "multiSelect",
          options: RENTAL_PAYMENT_STATUS.options(),
        },
      },
      {
        id: "total",
        accessorKey: "totalAmount",
        cell: ({ row }) => (
          <DataTableAmountText>{formatMoney(row.original.totalAmount ?? 0, currencyCode)}</DataTableAmountText>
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
                <IconActionButton aria-label={t("Close rental")} onClick={() => onClose(rental)}>
                  <InvoiceIcon />
                </IconActionButton>
              ) : null}
              <IconActionButton aria-label={t("Edit")} onClick={() => onEdit(rental)} disabled={closed}>
                <PencilIcon />
              </IconActionButton>
              <IconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => askDelete(rental)}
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
    [vehiclesByPublicId, customerNames, actingId, onEdit, onClose, currencyCode, runStatusChange, askDelete],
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
