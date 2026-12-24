import { useCustomerSales } from "@/features/customers/customer-data";
import type { Customer } from "@/features/customers/customers-storage";
import CustomerSalesReport from "./CustomerSalesReport";
import { Figure } from "@/components/ui/figure";
import { HistoryDialog } from "@/components/ui/history-dialog";
import { formatNumber, formatTotalsByCurrency } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { customerDisplayName } from "@/shared/customer-name";
import { salesByDay } from "@/shared/sale-returns";

/** A customer's sales in a dialog, opened from the Customers page's table and the customer's page (pages compose it). */
export default function PurchaseHistoryDialog({ customer, onClose }: { customer: Customer | null; onClose: () => void }) {
  const { currencyCode } = useBusinessCurrency();
  const { data: sales, isPending, isError, refetch } = useCustomerSales(customer?.id ?? "", { enabled: customer !== null });
  return (
    <HistoryDialog
      open={customer !== null}
      onClose={onClose}
      title={t("Purchase history")}
      description={customer ? customerDisplayName(customer) : undefined}
      facts={
        sales?.length
          ? [
              { label: t("Sales"), value: <Figure>{formatNumber(sales.length)}</Figure> },
              { label: t("Total"), value: <Figure>{formatTotalsByCurrency(salesByDay(sales), currencyCode)}</Figure> },
            ]
          : undefined
      }
    >
      <CustomerSalesReport
        related
        customers={customer ? [customer] : []}
        sales={sales ?? []}
        loading={isPending}
        error={isError && sales === undefined ? t("Couldn't load data") : undefined}
        onRetry={() => void refetch()}
        emptyLabel={t("No purchase history found for this customer")}
      />
    </HistoryDialog>
  );
}
