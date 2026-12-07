import { ACTION_TONES, type ActionsDialogOption } from "@/components/ui/actions-dialog";
import { ActionsMenu } from "@/components/ui/actions-menu";
import { ClipboardList, Trash2, Truck } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import type { CustomerSaleRecord } from "@/lib/storage";

interface SaleActionsMenuProps {
  sale: CustomerSaleRecord;
  onDeliveryNote: (sale: CustomerSaleRecord) => void;
  onFiscalDocuments: (sale: CustomerSaleRecord) => void;
  onDelete: (sale: CustomerSaleRecord) => void;
}

/**
 * What is done to a sale now and then: its row keeps the two frequent actions
 * (send for invoicing, edit) and lists the rest in this menu.
 */
export function SaleActionsMenu({ sale, onDeliveryNote, onFiscalDocuments, onDelete }: SaleActionsMenuProps) {
  const documents: Array<ActionsDialogOption & { run: (sale: CustomerSaleRecord) => void }> = [
    {
      key: "delivery-note",
      icon: Truck,
      accent: ACTION_TONES.neutral,
      title: t("Issue delivery note"),
      description: t("A numbered note for the goods of this sale, to travel with them."),
      run: onDeliveryNote,
    },
    {
      key: "fiscal-documents",
      icon: ClipboardList,
      accent: ACTION_TONES.neutral,
      title: t("Recorded fiscal documents"),
      description: t("The receipts and invoices you issued for this sale outside the app."),
      run: onFiscalDocuments,
    },
  ];
  const record: typeof documents = [
    {
      key: "delete",
      icon: Trash2,
      accent: ACTION_TONES.danger,
      title: t("Delete sale"),
      description: t("Removes the sale from the ledger. You confirm before anything is deleted."),
      run: onDelete,
    },
  ];

  return (
    <ActionsMenu
      sections={[
        { key: "documents", title: t("Documents"), options: documents },
        { key: "record", title: t("Sale"), options: record },
      ]}
      onAction={(key) => [...documents, ...record].find((option) => option.key === key)?.run(sale)}
    />
  );
}
