import { useCallback, useMemo, useState } from "react";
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
import { Invoice, Pencil, Trash2 } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import {
  deleteRentalAgreement,
  updateRentalAgreementStatus,
  type RentalAgreementRecord,
  type RentalAgreementStatus,
  type VehicleRecord,
} from "@/lib/vehicles-storage";
import { StatusTimeline } from "./StatusTimeline";
import {
  RENTAL_PAYMENT_STATUS_LABELS,
  RENTAL_STATUS_LABELS,
  formatVehicleCurrency,
  formatVehicleDateTime,
  formatVehicleHeadline,
} from "./vehicle-ui";
import type { Customer } from "@/lib/storage";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

interface RentalAgreementsTableProps {
  rentals: RentalAgreementRecord[];
  vehicles: VehicleRecord[];
  customers: Customer[];
  onEdit: (rental: RentalAgreementRecord) => void;
  onClose: (rental: RentalAgreementRecord) => void;
  onChanged?: () => void;
}

const RENTAL_STEPS: Array<{
  value: RentalAgreementStatus;
  label: string;
  locked?: boolean;
}> = [
  { value: "reserved", label: RENTAL_STATUS_LABELS.reserved },
  { value: "active", label: RENTAL_STATUS_LABELS.active },
  { value: "completed", label: RENTAL_STATUS_LABELS.completed, locked: true },
];

const RENTAL_SIDE_STATES: Array<{
  value: RentalAgreementStatus;
  label: string;
  tone?: "destructive" | "muted";
  icon?: "x";
}> = [
  {
    value: "overdue",
    label: RENTAL_STATUS_LABELS.overdue,
    tone: "destructive",
  },
  {
    value: "cancelled",
    label: RENTAL_STATUS_LABELS.cancelled,
    tone: "destructive",
    icon: "x",
  },
];

const RentalAgreementsTable = ({
  rentals,
  vehicles,
  customers,
  onEdit,
  onClose,
  onChanged,
}: RentalAgreementsTableProps) => {
  const { currencyCode } = useOrganizationCurrency();
  const { toast } = useToast();
  const [pendingDelete, setPendingDelete] =
    useState<RentalAgreementRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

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

  const runStatusChange = useCallback(
    async (rental: RentalAgreementRecord, next: RentalAgreementStatus) => {
      if (next === rental.agreementStatus) return;
      if (next === "completed") {
        // Closing a rental requires return mileage + final amount —
        // open the dedicated dialog.
        onClose(rental);
        return;
      }
      setActingId(rental.publicId);
      try {
        await updateRentalAgreementStatus(
          rental.publicId,
          next as Exclude<RentalAgreementStatus, "completed">,
        );
        toast({
          title: t("Changes saved"),
          description: t("Your updates have been saved."),
        });
        onChanged?.();
      } finally {
        setActingId(null);
      }
    },
    [onClose, onChanged, toast],
  );

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteRentalAgreement(pendingDelete.publicId);
      toast({
        title: t("Deleted"),
        description: t("The item has been removed."),
      });
      onChanged?.();
      setPendingDelete(null);
    } catch (error) {
      toast({
        title: t("Couldn't delete"),
        description:
          error instanceof Error ? error.message : t("Failed to delete"),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const columns = useMemo<ColumnDef<RentalAgreementRecord>[]>(
    () => [
      {
        id: "pickupAt",
        accessorKey: "pickupAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Pickup")} />
        ),
        cell: ({ row }) => formatVehicleDateTime(row.original.pickupAt),
        sortingFn: (a, b) => a.original.pickupAt.localeCompare(b.original.pickupAt),
        meta: { label: t("Pickup") },
      },
      {
        id: "vehicle",
        accessorFn: (row) => {
          const vehicle = row.vehiclePublicId
            ? vehiclesByPublicId.get(row.vehiclePublicId)
            : undefined;
          return vehicle ? formatVehicleHeadline(vehicle) : "";
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Vehicle")} />
        ),
        cell: ({ row }) => {
          const vehicle = row.original.vehiclePublicId
            ? vehiclesByPublicId.get(row.original.vehiclePublicId)
            : undefined;
          return vehicle ? (
            <DataTableTextStack>
              <DataTablePrimaryText>
                {formatVehicleHeadline(vehicle)}
              </DataTablePrimaryText>
              {vehicle.licensePlate ? (
                <DataTableSecondaryText>
                  <DataTableCodeText>{vehicle.licensePlate}</DataTableCodeText>
                </DataTableSecondaryText>
              ) : null}
            </DataTableTextStack>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          );
        },
        // The toolbar's text filter replicates the previous multi-field
        // search: rental id, vehicle headline, plate, customer name.
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLowerCase();
          if (!term) return true;
          const rental = row.original;
          const vehicle = rental.vehiclePublicId
            ? vehiclesByPublicId.get(rental.vehiclePublicId)
            : undefined;
          const customer = rental.customerPublicId
            ? customersByPublicId.get(rental.customerPublicId)
            : undefined;
          const haystack = [
            rental.publicId,
            vehicle ? formatVehicleHeadline(vehicle) : "",
            vehicle?.licensePlate,
            customer?.full_name,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return haystack.includes(term);
        },
        enableSorting: false,
        meta: {
          label: t("Vehicle"),
          variant: "text",
          placeholder: t("Search..."),
        },
        enableHiding: false,
      },
      {
        id: "customer",
        accessorFn: (row) =>
          (row.customerPublicId
            ? customersByPublicId.get(row.customerPublicId)?.full_name
            : undefined) ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Customer")} />
        ),
        cell: ({ row }) => {
          const customer = row.original.customerPublicId
            ? customersByPublicId.get(row.original.customerPublicId)
            : undefined;
          return customer ? (
            customer.full_name
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          );
        },
        enableSorting: false,
        meta: { label: t("Customer") },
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
            <DataTableAmountText>
              {formatVehicleCurrency(row.original.totalAmount ?? 0, currencyCode)}
            </DataTableAmountText>
          </div>
        ),
        sortingFn: (a, b) =>
          (a.original.totalAmount ?? 0) - (b.original.totalAmount ?? 0),
        meta: { label: t("Total Amount") },
      },
      {
        id: "agreementStatus",
        accessorKey: "agreementStatus",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Status")} />
        ),
        cell: ({ row }) => (
          <StatusTimeline<RentalAgreementStatus>
            steps={RENTAL_STEPS}
            current={row.original.agreementStatus}
            sideStates={RENTAL_SIDE_STATES}
            disabled={actingId === row.original.publicId}
            onSelect={(next) => runStatusChange(row.original, next)}
          />
        ),
        enableSorting: false,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: (
            Object.keys(RENTAL_STATUS_LABELS) as Array<
              keyof typeof RENTAL_STATUS_LABELS
            >
          ).map((value) => ({
            value,
            label: t(RENTAL_STATUS_LABELS[value]),
          })),
        },
        size: 280,
      },
      {
        // Filter-only column: payment status isn't displayed anywhere in the
        // table, so it lives on a permanently hidden column (initialState
        // hides it; enableHiding: false keeps it out of the Columns menu).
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
          options: (
            Object.keys(RENTAL_PAYMENT_STATUS_LABELS) as Array<
              keyof typeof RENTAL_PAYMENT_STATUS_LABELS
            >
          ).map((value) => ({
            value,
            label: t(RENTAL_PAYMENT_STATUS_LABELS[value]),
          })),
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const rental = row.original;
          const closed =
            rental.agreementStatus === "completed" ||
            rental.agreementStatus === "cancelled";
          return (
            // Always-visible action buttons — never a dots menu.
            <div className="flex items-center justify-end gap-1">
              {!closed ? (
                <DataTableIconActionButton
                  aria-label={t("Send for invoicing")}
                  tone="accent"
                  onClick={() => onClose(rental)}
                >
                  <Invoice className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              <DataTableIconActionButton
                aria-label={t("Edit")}
                onClick={() => onEdit(rental)}
                disabled={closed}
              >
                <Pencil className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => setPendingDelete(rental)}
                disabled={closed}
              >
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </div>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 124,
      },
    ],
    [
      vehiclesByPublicId,
      customersByPublicId,
      actingId,
      runStatusChange,
      onEdit,
      onClose,
      currencyCode,
    ],
  );

  const table = useReactTable({
    data: rentals,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "pickupAt", desc: true }],
      columnVisibility: { paymentStatus: false },
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  if (rentals.length === 0) {
    return (
      <DataTableZeroState
        icon={
          <StaticModuleIcon module="vehicles" className="h-12 w-12 opacity-50" />
        }
        title={t("No rental agreements match your filters")}
        description={t(
          "Try adjusting your search or filters to find what you need.",
        )}
      />
    );
  }

  return (
    <>
      <DataTable table={table} summaryLabel={t("Rental Agreements")}>
        <DataTableToolbar table={table} />
      </DataTable>
      <DeleteConfirmDialog
        open={Boolean(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
        title={t("Delete Rental")}
        description={t("This action cannot be undone.")}
        itemName={pendingDelete?.publicId}
        onConfirm={handleConfirmDelete}
        isLoading={deleting}
      />
    </>
  );
};

export default RentalAgreementsTable;
