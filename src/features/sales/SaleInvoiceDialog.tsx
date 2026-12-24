// Invoicing a sale: the one invoicing flow (InvoiceDraftDialog) with the
// sale's facts beside it, owned by the sales feature like a repair order's.
import InvoiceDraftDialog from "@/features/invoicing/InvoiceDraftDialog";
import { createCustomerSaleInvoice } from "@/features/invoicing/invoices-storage";
import { formatDate, formatMoney, formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import type { CustomerSaleRecord } from "./sales-storage";
import { customerOrWalkIn } from "@/lib/walk-in";

interface SaleInvoiceDialogProps {
  open: boolean;
  onClose: () => void;
  sale: CustomerSaleRecord | undefined;
}

const SaleInvoiceDialog = ({ open, onClose, sale }: SaleInvoiceDialogProps) => (
  <InvoiceDraftDialog
    open={open}
    onClose={onClose}
    title={t("Send for invoicing")}
    customerId={sale?.customerId}
    customerType={sale?.customerType}
    sourceDetails={
      sale
        ? [
            { label: t("Customer"), value: customerOrWalkIn(sale.customerName) },
            { label: t("Sale ID"), value: sale.id },
            { label: t("Date"), value: formatDate(sale.date) },
            { label: t("Items"), value: formatNumber(sale.items?.length ?? 0) },
            { label: t("Amount"), value: formatMoney(sale.amount, sale.currency) },
          ]
        : []
    }
    onConfirm={(values) => {
      if (!sale) throw new Error(t("Sale not found"));
      return createCustomerSaleInvoice(sale.id, values);
    }}
  />
);

export default SaleInvoiceDialog;
