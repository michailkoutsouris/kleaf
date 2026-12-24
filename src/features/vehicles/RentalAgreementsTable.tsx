import { useMemo } from "react";
import { formatDate, formatMoney, RECORD_DATE_TIME, useDisplayMemo } from "@/lib/formats";
import { CLOSED_RENTAL_STATUSES, RENTAL_MACHINE } from "@/shared/vocabularies";
import type { ColumnDef } from "@tanstack/react-table";
import { InvoiceIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { FilesButton } from "@/components/files/RecordFiles";
import { relatedListPreset } from "@/components/ui/data-table/related";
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
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import {
  deleteRentalAgreement,
  updateRentalAgreementStatus,
  type RentalAgreementRecord,
  type VehicleRecord,
} from "./vehicles-storage";
import {
  RENTAL_PAYMENT_STATUS,
  RENTAL_STATUS,
} from "./vehicle-ui";
import { useVehicleLookup, vehicleColumns, VEHICLE_COLUMNS } from "./vehicle-columns";
import { useRowDelete } from "@/hooks/use-row-delete";
import type { Customer } from "@/features/customers/customers-storage";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { customerDisplayName } from "@/shared/customer-name";
import { useStatusChange } from "@/hooks/use-status-change";
import { RECORD_WORDING } from "@/lib/record-wording";

const rentalId = (rental: RentalAgreementRecord) => rental.publicId;
const rentalStatus = (rental: RentalAgreementRecord) => rental.agreementStatus;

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
  const { currencyCode } = useBusinessCurrency();
  const remove = useRowDelete<RentalAgreementRecord>(
    rentals,
    (rental, options) => deleteRentalAgreement(rental.publicId, options),
    { kind: "rental_agreement", name: (rental) => rental.publicId },
  );
  const askDelete = remove.ask;
  const vehiclesByPublicId = useVehicleLookup(vehicles);
  const customerNames = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customerDisplayName(customer)])),
    [customers],
  );


  // Completing a rental takes the return mileage and the final amount: only its own dialog (the row's Close) reaches it.
  const { actingId, options: optionsFor, change: runStatusChange } = useStatusChange({
    rowId: rentalId,
    status: rentalStatus,
    vocabulary: RENTAL_STATUS,
    machine: RENTAL_MACHINE,
    save: updateRentalAgreementStatus,
    saved: () => ({ title: t("Changes saved"), description: t("Your updates have been saved."), actions: [toastLinks.vehicleTab("rentals")] }),
  });

  const columns = useDisplayMemo<ColumnDef<RentalAgreementRecord>[]>(
    () => [
      // The toolbar's search reads the rental, its vehicle, plate and customer.
      ...vehicleColumns<RentalAgreementRecord>(vehiclesByPublicId, {
        fields: (rental) => [rental.publicId, rental.customerId ? customerNames.get(rental.customerId) : undefined],
        placeholder: t(RECORD_WORDING.rental_agreement.search),
      }),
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
        meta: { label: t("Expected return") },
      },
      {
        id: "agreementStatus",
        accessorKey: "agreementStatus",
        cell: ({ row }) => (
          <StatusSelect
            label={t("Status")}
            value={row.original.agreementStatus}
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
          <DataTableAmountText>{formatMoney(row.original.totalAmount ?? 0, row.original.currency ?? currencyCode)}</DataTableAmountText>
        ),
        sortingFn: (a, b) => (a.original.totalAmount ?? 0) - (b.original.totalAmount ?? 0),
        meta: { label: t("Total amount"), align: "right", money: true },
      },
      rowActionsColumn<RentalAgreementRecord>(
        (rental) => {
          const closed = CLOSED_RENTAL_STATUSES.includes(rental.agreementStatus);
          return (
            <>
              {closed ? (
                <FilesButton recordId={rental.publicId} />
              ) : (
                <IconActionButton aria-label={t("Close rental")} onClick={() => onClose(rental)}>
                  <InvoiceIcon />
                </IconActionButton>
              )}
              <IconActionButton aria-label={t(RECORD_WORDING.rental_agreement.edit)} onClick={() => onEdit(rental)} disabled={closed}>
                <PencilIcon />
              </IconActionButton>
              <IconActionButton
                aria-label={t(RECORD_WORDING.rental_agreement.delete)}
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
    [vehiclesByPublicId, customerNames, actingId, onEdit, onClose, currencyCode, optionsFor, runStatusChange, askDelete],
  );

  const preset = relatedListPreset(related, VEHICLE_COLUMNS, { paymentStatus: false });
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
        {preset.toolbar ? <DataTableToolbar table={table} exportName="rentals" /> : null}
      </DataTable>
      <DeleteConfirmDialog {...remove.dialogProps} title={t(RECORD_WORDING.rental_agreement.delete)} />
    </>
  );
};

export default RentalAgreementsTable;
