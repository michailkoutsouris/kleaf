// Invoicing a repair order: the one invoicing flow (InvoiceDraftDialog) with
// the order's facts beside it. The order's own feature owns it, like closing
// a rental, so every list of repair orders can invoice one.
import InvoiceDraftDialog from "@/features/invoicing/InvoiceDraftDialog";
import { createRepairOrderInvoice } from "@/features/invoicing/invoices-storage";
import { formatDate, formatMoney, formatNumber, RECORD_DATE } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { SOURCE_PAYMENT_METHOD } from "@/shared/business-documents";
import type { RepairOrderRecord } from "./vehicles-storage";

interface RepairOrderInvoiceDialogProps {
  open: boolean;
  onClose: () => void;
  order: RepairOrderRecord | undefined;
}

const RepairOrderInvoiceDialog = ({ open, onClose, order }: RepairOrderInvoiceDialogProps) => (
  <InvoiceDraftDialog
    open={open}
    onClose={onClose}
    title={t("Send for invoicing")}
    paymentMethod={SOURCE_PAYMENT_METHOD.vehicle_repair_order}
    customerId={order?.customerId}
    sourceDetails={
      order
        ? [
            { label: t("Repair order"), value: order.publicId },
            ...(order.complaint ? [{ label: t("Complaint"), value: order.complaint }] : []),
            { label: t("Opened"), value: formatDate(order.openedAt, RECORD_DATE) },
            { label: t("Items"), value: formatNumber(order.items?.length ?? 0) },
            { label: t("Total amount"), value: formatMoney(order.totalAmount, order.currency) },
          ]
        : []
    }
    onConfirm={(values) => {
      if (!order) throw new Error(t("Repair order not found"));
      return createRepairOrderInvoice(order.publicId, order.version, values);
    }}
  />
);

export default RepairOrderInvoiceDialog;
