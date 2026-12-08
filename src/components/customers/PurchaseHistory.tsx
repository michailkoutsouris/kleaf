import { useCustomerSales } from "@/components/customers/customer-data";
import { Button } from "@/components/ui/button";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import type { Customer } from "@/lib/storage";
import { t } from "@/lib/i18n";
import {
  Table,
  TableBody,
  TableCell,
  TableRow,
} from "@/components/ui/table";
import {
  DataTableDateText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { ShoppingCartIcon, XIcon } from "@/components/ui/phosphor-icons";
import { TableSkeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { formatMoney } from "@/shared/currency";
import { formatDate as formatLocaleDate } from "@/lib/formats";
import { salePaymentMethodLabel } from "@/components/reports/sale-payment";

/** A customer's sales in a dialog, opened from the Customers table and the customer's page. */
export default function PurchaseHistoryDialog({ customer, onClose }: { customer: Customer | null; onClose: () => void }) {
  return (
    <FormDialogShell showsMoney open={customer !== null} onClose={onClose} size="3xl" title={t("Purchase History")} description={customer?.full_name}>
      {customer ? <PurchaseHistory customerId={customer.id} /> : null}
      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          <XIcon />
          {t("Close")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}

export const PurchaseHistory = ({ customerId }: { customerId: string }) => {
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const { data, isPending: loading } = useCustomerSales(customerId);
  const sales = data ?? [];

  const formatCurrency = (amount: number) => {
    return formatMoney(amount, organizationCurrency);
  };

  const formatDate = (dateStr: string) => {
    try {
      return formatLocaleDate(dateStr);
    } catch {
      return dateStr;
    }
  };

  const totalPurchaseValue = sales.reduce((sum, sale) => sum + sale.amount, 0);

  if (loading) {
    return (
      <TableSkeleton rows={4} columns={4} />
    );
  }

  if (sales.length === 0) {
    return (
      <EmptyState
        icon={<ShoppingCartIcon />}
        title={t("No purchase history found for this customer")}
        description={t("Sales will appear here once linked to this customer")}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="py-2 text-center">
        <div className="text-sm text-muted-foreground">
          {t("Total purchase value")}
        </div>
        <div className="text-3xl font-medium tracking-display text-heading">
          {formatCurrency(totalPurchaseValue)}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {sales.length} {sales.length === 1 ? t("purchase") : t("purchases")}
        </div>
      </div>

      {/* Tables are open ledger sheets now — no surface chrome left to strip. */}
      <div>
        <Table>
          <TableBody>
            {sales.map((sale) => {
              const saleNotes = sale.notes?.trim();

              return (
                <TableRow key={sale.id}>
                  <TableCell className="pl-0 align-top">
                    <DataTableDateText>{formatDate(sale.date)}</DataTableDateText>
                    {saleNotes ? (
                      <DataTableSecondaryText className="mt-0.5 overflow-visible whitespace-pre-wrap break-words text-foreground/72">
                        {saleNotes}
                      </DataTableSecondaryText>
                    ) : null}
                  </TableCell>
                  <TableCell align="right" className="align-top">
                    {formatCurrency(sale.amount)}
                  </TableCell>
                  <TableCell className="capitalize align-top pr-0">
                    {salePaymentMethodLabel(sale.paymentMethod) || t("N/A")}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};
