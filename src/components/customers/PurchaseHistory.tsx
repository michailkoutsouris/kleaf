import { useEffect, useState } from "react";
import { getCustomerSales, type CustomerSaleRecord } from "@/lib/storage";
import { getLanguage, t } from "@/lib/i18n";
import {
  Table,
  TableBody,
  TableCell,
  TableRow,
} from "@/components/ui/table";
import {
  DataTableDateText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { format } from "date-fns";
import { ShoppingCart } from "@/components/ui/phosphor-icons";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { formatMoney, getCurrencyLocale } from "@/shared/currency";

interface PurchaseHistoryProps {
  customerId: string;
}

const PurchaseHistory = ({ customerId }: PurchaseHistoryProps) => {
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const [sales, setSales] = useState<CustomerSaleRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadSales = async () => {
      setLoading(true);
      try {
        const allSales = await getCustomerSales();
        const customerSales = allSales.filter(
          (sale) => sale.customerId === customerId
        );
        // Sort by date descending
        customerSales.sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
        );
        setSales(customerSales);
      } catch (error) {
        console.error("Error loading purchase history:", error);
      } finally {
        setLoading(false);
      }
    };

    loadSales();
  }, [customerId]);

  const formatCurrency = (amount: number) => {
    return formatMoney(amount, organizationCurrency, {
      locale: getCurrencyLocale(getLanguage() === "el" ? "el" : "en"),
    });
  };

  const formatDate = (dateStr: string) => {
    try {
      return format(new Date(dateStr), "dd/MM/yyyy");
    } catch {
      return dateStr;
    }
  };

  const totalPurchaseValue = sales.reduce((sum, sale) => sum + sale.amount, 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8 text-muted-foreground">
        {t("Loading...")}
      </div>
    );
  }

  if (sales.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <ShoppingCart className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">
          {t("No purchase history found for this customer")}
        </p>
        <p className="text-sm text-muted-foreground mt-2">
          {t("Sales will appear here once linked to this customer")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="korvin-dialog-surface p-4 text-center">
        <div className="text-sm text-muted-foreground">
          {t("Total purchase value")}
        </div>
        <div className="text-3xl font-semibold tracking-[-0.02em] text-foreground">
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
                <TableRow key={sale.id} className="hover:bg-transparent">
                  <TableCell className="pl-0 align-top">
                    <DataTableTextStack>
                      <DataTableDateText>{formatDate(sale.date)}</DataTableDateText>
                      {saleNotes ? (
                        <DataTableSecondaryText className="overflow-visible whitespace-pre-wrap break-words text-foreground/72">
                          {saleNotes}
                        </DataTableSecondaryText>
                      ) : null}
                    </DataTableTextStack>
                  </TableCell>
                  <TableCell className="text-right align-top">
                    {formatCurrency(sale.amount)}
                  </TableCell>
                  <TableCell className="capitalize align-top pr-0">
                    {sale.paymentMethod || t("N/A")}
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

export default PurchaseHistory;
