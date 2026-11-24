import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { X } from "@/components/ui/phosphor-icons";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState } from "@/components/ui/state";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import {
  formatSupplierCurrency,
  formatSupplierDate,
} from "@/components/suppliers/supplier-ui";
import { getLanguage, t } from "@/lib/i18n";
import type {
  InventorySupplier,
  PurchaseOrder,
  PurchaseOrderPaymentStatus,
  PurchaseOrderStatus,
} from "@/lib/storage";
import { cn } from "@/lib/utils";
import { formatMoney, getCurrencyLocale } from "@/shared/currency";

const ORDER_STATUS_BADGE: Record<
  PurchaseOrderStatus,
  {
    variant: "default" | "secondary" | "outline" | "destructive";
    className?: string;
  }
> = {
  draft: { variant: "outline", className: "text-muted-foreground" },
  pending: { variant: "secondary" },
  approved: { variant: "default" },
  ordered: { variant: "default" },
  partial: { variant: "secondary" },
  received: { variant: "default" },
  cancelled: { variant: "destructive" },
  closed: { variant: "outline", className: "text-muted-foreground" },
};

const ORDER_STATUS_LABEL_KEY: Record<PurchaseOrderStatus, string> = {
  draft: "Draft",
  pending: "Pending",
  approved: "Approved",
  ordered: "Ordered",
  partial: "Partial",
  received: "Received",
  cancelled: "Cancelled",
  closed: "Closed",
};

const PAYMENT_STATUS_BADGE: Record<
  PurchaseOrderPaymentStatus,
  {
    variant: "default" | "secondary" | "outline" | "destructive";
    className?: string;
  }
> = {
  unpaid: { variant: "destructive" },
  partial: { variant: "secondary" },
  paid: { variant: "default" },
};

const PAYMENT_STATUS_LABEL_KEY: Record<PurchaseOrderPaymentStatus, string> = {
  unpaid: "Unpaid",
  partial: "Partial",
  paid: "Paid",
};

interface SupplierOrderHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orders: PurchaseOrder[];
  supplier?: Pick<InventorySupplier, "currency" | "name"> | null;
}

function SupplierOrderHistoryDialog({
  open,
  onOpenChange,
  orders,
  supplier,
}: SupplierOrderHistoryDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogShell
        contentClassName="max-w-3xl"
        title={t("Purchase Orders")}
        description={supplier?.name}
      >
        <SupplierOrderHistory
          orders={orders}
          supplierCurrency={supplier?.currency}
        />
        <FormDialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" />
            {t("Close")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}

function SupplierOrderHistory({
  orders,
  supplierCurrency,
}: {
  orders: PurchaseOrder[];
  supplierCurrency?: string;
}) {
  const formatOrderAmount = (amount: number, currency: string | undefined) =>
    formatMoney(amount, currency || supplierCurrency, {
      locale: getCurrencyLocale(getLanguage() === "el" ? "el" : "en"),
    });

  const totalOrderValue = orders.reduce((sum, order) => {
    if (order.status === "cancelled") return sum;
    return sum + Number(order.total ?? 0);
  }, 0);
  const sortedOrders = [...orders].sort((a, b) =>
    (b.orderDate ?? "").localeCompare(a.orderDate ?? ""),
  );

  if (sortedOrders.length === 0) {
    return (
      <EmptyState
        density="compact"
        icon={<StaticModuleIcon module="suppliers-orders" className="h-10 w-10" />}
        title={t("No purchase orders yet")}
        description={t(
          "Create a purchase order once suppliers and items are ready.",
        )}
        className="border-0 bg-transparent py-12"
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="korvin-dialog-surface p-4 text-center">
        <div className="text-sm text-muted-foreground">
          {t("Purchase volume")}
        </div>
        <div className="text-3xl font-semibold tracking-[-0.02em] text-foreground">
          {formatSupplierCurrency(totalOrderValue, supplierCurrency)}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {sortedOrders.length} {t("orders")}
        </div>
      </div>

      {/* Tables are open ledger sheets now — no surface chrome left to strip. */}
      <div>
        <Table>
          <TableBody>
            {sortedOrders.map((order) => {
              const badgeStyle = ORDER_STATUS_BADGE[order.status];
              const paymentBadgeStyle =
                PAYMENT_STATUS_BADGE[order.paymentStatus];

              return (
                <TableRow key={order.id} className="hover:bg-transparent">
                  <TableCell className="pl-0 align-top">
                    <DataTableTextStack>
                      <DataTableCodeText className="text-foreground">
                        {order.id}
                      </DataTableCodeText>
                      {order.itemCount ? (
                        <DataTableSecondaryText>
                          {order.itemCount} {t("items")}
                        </DataTableSecondaryText>
                      ) : null}
                    </DataTableTextStack>
                  </TableCell>
                  <TableCell className="align-top">
                    <DataTableDateText>
                      {formatSupplierDate(order.orderDate)}
                    </DataTableDateText>
                  </TableCell>
                  <TableCell className="align-top">
                    <Badge
                      variant={badgeStyle.variant}
                      className={badgeStyle.className}
                    >
                      {t(ORDER_STATUS_LABEL_KEY[order.status])}
                    </Badge>
                  </TableCell>
                  <TableCell className="align-top">
                    <Badge
                      variant={paymentBadgeStyle.variant}
                      className={cn(paymentBadgeStyle.className)}
                    >
                      {t(PAYMENT_STATUS_LABEL_KEY[order.paymentStatus])}
                    </Badge>
                  </TableCell>
                  <TableCell className="pr-0 text-right align-top">
                    <DataTableAmountText>
                      {formatOrderAmount(
                        Number(order.total ?? 0),
                        order.currency,
                      )}
                    </DataTableAmountText>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export { SupplierOrderHistoryDialog };
