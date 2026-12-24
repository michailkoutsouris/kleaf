import { ActionsMenu, type ActionsMenuOption } from "@/components/ui/actions-menu";
import { ClipboardTextIcon, TrashIcon, TruckIcon, WalletIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import type { CustomerSaleRecord } from "./sales-storage";

interface SaleActionsMenuProps {
  sale: CustomerSaleRecord;
  onPayments: (sale: CustomerSaleRecord) => void;
  onDeliveryNote: (sale: CustomerSaleRecord) => void;
  onFiscalDocuments: (sale: CustomerSaleRecord) => void;
  onDelete: (sale: CustomerSaleRecord) => void;
}

/**
 * What is done to a sale now and then: its row keeps the two frequent actions
 * (send for invoicing, edit) and lists the rest in this menu.
 */
export function SaleActionsMenu({ sale, onPayments, onDeliveryNote, onFiscalDocuments, onDelete }: SaleActionsMenuProps) {
  const payment: Array<ActionsMenuOption & { run: (sale: CustomerSaleRecord) => void }> = [
    {
      key: "payments",
      icon: WalletIcon,
      tone: "neutral",
      title: t("Payments"),
      description: t("What the customer paid and when, and what is still owed."),
      run: onPayments,
    },
  ];
  const documents: typeof payment = [
    {
      key: "delivery-note",
      icon: TruckIcon,
      tone: "neutral",
      title: t("Issue delivery note"),
      description: t("A numbered note for the goods of this sale, to travel with them."),
      run: onDeliveryNote,
    },
    {
      key: "fiscal-documents",
      icon: ClipboardTextIcon,
      tone: "neutral",
      title: t("Recorded fiscal documents"),
      description: t("The receipts and invoices you issued for this sale outside the app."),
      run: onFiscalDocuments,
    },
  ];
  const record: typeof payment = [
    {
      key: "delete",
      icon: TrashIcon,
      tone: "danger",
      title: t(RECORD_WORDING.customer_sale.delete),
      description: t("Removes the sale from the ledger. You confirm before anything is deleted."),
      run: onDelete,
    },
  ];

  return (
    <ActionsMenu
      sections={[
        { key: "payment", title: t("Payment"), options: payment },
        { key: "documents", title: t("Documents"), options: documents },
        { key: "record", title: t("Sale"), options: record },
      ]}
      onAction={(key) => [...payment, ...documents, ...record].find((option) => option.key === key)?.run(sale)}
    />
  );
}
