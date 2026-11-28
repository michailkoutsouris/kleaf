import { useEffect, useState } from "react";

import {
  ACTION_TONES,
  ActionsDialog,
  type ActionsDialogOption,
} from "@/components/ui/actions-dialog";
import { ClipboardList, Trash2, Truck } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import type { CustomerSaleRecord } from "@/lib/storage";

interface SaleActionsDialogProps {
  /** The sale whose actions are open; null closes the dialog. */
  sale: CustomerSaleRecord | null;
  onClose: () => void;
  onDeliveryNote: (sale: CustomerSaleRecord) => void;
  onFiscalDocuments: (sale: CustomerSaleRecord) => void;
  onDelete: (sale: CustomerSaleRecord) => void;
}

/**
 * What is done to a sale now and then: its row keeps the two frequent actions
 * (send for invoicing, edit) and opens this for the rest.
 */
export function SaleActionsDialog({ sale, onClose, onDeliveryNote, onFiscalDocuments, onDelete }: SaleActionsDialogProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    if (sale) setSelectedKey(null);
  }, [sale]);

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

  const submit = () => {
    const selected = [...documents, ...record].find((option) => option.key === selectedKey);
    if (!sale || !selected) return;
    onClose();
    selected.run(sale);
  };

  return (
    <ActionsDialog
      open={sale !== null}
      onClose={onClose}
      title={t("Sale actions")}
      description={sale ? `${sale.id} · ${sale.customerName?.trim() || t("Unknown customer")}` : undefined}
      sections={[
        { key: "documents", title: t("Documents"), options: documents },
        { key: "record", title: t("Sale"), options: record },
      ]}
      selectedKey={selectedKey}
      onSelect={setSelectedKey}
      onSubmit={submit}
      submitLabel={t("Continue")}
    />
  );
}
