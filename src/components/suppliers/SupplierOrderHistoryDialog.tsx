import { purchaseVolume, SupplierOrdersTable } from "@/components/suppliers/SupplierOrdersTable";
import { Button } from "@/components/ui/button";
import { XIcon } from "@/components/ui/phosphor-icons";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { DetailFacts } from "@/components/ui/page-header";
import { t } from "@/lib/i18n";
import type { InventorySupplier } from "@/lib/suppliers-storage";
import type { PurchaseOrder } from "@/lib/purchase-orders-storage";
import { formatMoney } from "@/lib/formats";
import { Figure } from "@/components/ui/figure";

interface SupplierOrderHistoryDialogProps {
  open: boolean;
  onClose: () => void;
  orders: PurchaseOrder[];
  supplier?: Pick<InventorySupplier, "currency" | "name"> | null;
}

/** A supplier's purchase orders as a record view: how many, what they come to, then the list. */
function SupplierOrderHistoryDialog({
  open,
  onClose,
  orders,
  supplier,
}: SupplierOrderHistoryDialogProps) {
  return (
    <FormDialogShell showsMoney
      open={open}
      onClose={onClose}
      size="3xl"
      allowDismiss
      title={t("Purchase orders")}
      description={supplier?.name}
    >
      <div className="grid gap-4">
        {orders.length > 0 ? (
          <DetailFacts
            items={[
              { label: t("Orders"), value: <Figure>{orders.length}</Figure> },
              {
                label: t("Purchase volume"),
                value: (
                  <Figure>
                    {formatMoney(purchaseVolume(orders), supplier?.currency)}
                  </Figure>
                ),
              },
            ]}
          />
        ) : null}
        <SupplierOrdersTable orders={orders} supplierCurrency={supplier?.currency} />
      </div>
      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          <XIcon />
          {t("Close")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}

export { SupplierOrderHistoryDialog };
