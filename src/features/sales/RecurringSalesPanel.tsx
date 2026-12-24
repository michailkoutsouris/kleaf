import type { ColumnDef } from "@tanstack/react-table";

import { RecurringPanel } from "@/components/RecurringPanel";
import { DataTablePrimaryText } from "@/components/ui/data-table-content";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { useDisplayMemo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { toastLinks } from "@/lib/toast-actions";
import CustomerSaleDialog from "./CustomerSaleDialog";
import { createNextSale, deleteRecurringSale, type RecurringSaleRecord } from "./sales-storage";

/** The recurring sales over the sales ledger, each with the button that creates its next sale. */
export function RecurringSalesPanel() {
  const read = useRpcQuery(api.recurringSales.listRecurringSales, {});
  const dialog = useDialogTarget<RecurringSaleRecord>();
  const nameColumns = useDisplayMemo<ColumnDef<RecurringSaleRecord>[]>(
    () => [
      {
        id: "customer",
        accessorKey: "customerName",
        cell: ({ row }) => <DataTablePrimaryText>{row.original.customerName}</DataTablePrimaryText>,
        enableSorting: false,
        enableHiding: false,
        meta: { label: t("Customer") },
      },
      {
        id: "items",
        accessorFn: (row) => row.items.map((item) => item.name).join(", "),
        enableSorting: false,
        meta: { label: t("Items") },
      },
    ],
    [],
  );

  return (
    <>
      <RecurringPanel<RecurringSaleRecord>
        kind="recurring_sale"
        read={read}
        title={t("Recurring sales")}
        hint={t("Rents, contracts, subscriptions: create each period's sale in one click.")}
        empty={t("No recurring sales yet.")}
        exportName="recurring-sales"
        nameColumns={nameColumns}
        name={(recurring) => recurring.customerName}
        create={{
          label: t("Create sale"),
          run: createNextSale,
          done: {
            title: t("Sale created"),
            description: t("An unpaid sale was created and the next due date advanced."),
            actions: [toastLinks.sales()],
          },
          failed: t("Couldn't create sale"),
        }}
        remove={deleteRecurringSale}
        removeNote={t("No more sales will be created from it. The sales it already created stay in the ledger.")}
        onAdd={dialog.openNew}
        onEdit={dialog.openEdit}
      />
      <CustomerSaleDialog open={dialog.open} onClose={dialog.close} recurring={dialog.record ?? null} />
    </>
  );
}
