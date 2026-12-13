import { HistoryDialog } from "@/components/ui/history-dialog";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import PurchaseOrdersTable from "./PurchaseOrdersTable";
import { purchaseFacts } from "./purchase-order-ui";
import type { InventorySupplier } from "@/features/suppliers/suppliers-storage";

/** A supplier's purchase orders in a dialog, read for that supplier alone; the Suppliers table opens it. */
export default function SupplierOrderHistoryDialog({
  supplier,
  suppliers,
  onClose,
}: {
  supplier: InventorySupplier | null;
  /** The supplier list the order table names its suppliers from. */
  suppliers: InventorySupplier[];
  onClose: () => void;
}) {
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const { data: orders, isPending, isError, refetch } = useRpcQuery(
    api.purchaseOrders.listPurchaseOrders,
    { supplierId: supplier?.id ?? "" },
    { enabled: supplier !== null },
  );
  return (
    <HistoryDialog
      open={supplier !== null}
      onClose={onClose}
      title={t("Purchase orders")}
      description={supplier?.name}
      facts={orders?.length ? purchaseFacts(orders, supplier?.currency || businessCurrency) : undefined}
    >
      <PurchaseOrdersTable
        related
        orders={orders ?? []}
        suppliers={suppliers}
        loading={isPending}
        error={isError && orders === undefined ? t("Couldn't load data") : undefined}
        onRetry={() => void refetch()}
        emptyLabel={t("No purchase orders yet")}
      />
    </HistoryDialog>
  );
}
