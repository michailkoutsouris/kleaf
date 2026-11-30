import { useEffect, useState } from "react";

import {
  ACTION_TONES,
  ActionsDialog,
  type ActionsDialogOption,
} from "@/components/ui/actions-dialog";
import { ClipboardList, Mail, Printer, Trash2, Truck, Undo2 } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { invoiceDisplayNumber, type InvoiceRecord } from "@/lib/invoices-storage";

type InvoiceAction = "print" | "email" | "delivery" | "fiscal" | "credit" | "remove";

interface InvoiceActionsDialogProps {
  /** The document whose actions are open; null closes the dialog. */
  invoice: InvoiceRecord | null;
  /** Whether the document already has a credit note (one per document). */
  credited: boolean;
  /** Whether this document's PDF is being rendered (a save or an email draft is under way). */
  busy?: boolean;
  onClose: () => void;
  onAction: (action: InvoiceAction, invoice: InvoiceRecord) => void;
}

/**
 * What is done to a business document now and then. Its row keeps preview and
 * Save PDF (or Issue, on a draft) and opens this for the rest; an action that
 * does not apply stays listed with the reason.
 */
export function InvoiceActionsDialog({ invoice, credited, busy = false, onClose, onAction }: InvoiceActionsDialogProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    if (invoice) setSelectedKey(null);
  }, [invoice]);

  const draft = invoice?.documentNumber == null;
  const cancelled = invoice?.cancelledAt != null;
  const deliveryNote = invoice?.documentKind === "delivery_note";
  const notIssued = draft ? t("Issue the document first.") : undefined;
  const creditReason = draft
    ? t("Issue the document first.")
    : cancelled
      ? t("This document was cancelled.")
      : credited
        ? t("This document already has a credit note.")
        : invoice?.documentKind === "credit_note" || deliveryNote
          ? t("Only an invoice or a receipt can be credited.")
          : undefined;

  const send: Array<ActionsDialogOption & { key: InvoiceAction }> = [
    {
      key: "print",
      icon: Printer,
      accent: ACTION_TONES.neutral,
      title: t("Print"),
      description: t("Print the document as its PDF shows it."),
      enabled: !draft,
      reason: notIssued,
    },
    {
      key: "email",
      icon: Mail,
      accent: ACTION_TONES.neutral,
      title: t("Email draft"),
      description: t("Save the PDF and open a draft in your mail app. Nothing is sent."),
      enabled: !draft && !busy,
      reason: notIssued ?? (busy ? t("The PDF is being prepared.") : undefined),
    },
  ];
  const followUp: typeof send = [
    ...(deliveryNote
      ? [
          {
            key: "delivery" as const,
            icon: Truck,
            accent: ACTION_TONES.info,
            title: t("Advance delivery status"),
            description: t("Move the delivery on: issued, in transit, delivered."),
            enabled: !cancelled && invoice?.deliveryDetails?.status !== "delivered",
            reason: cancelled ? t("This document was cancelled.") : t("The goods were delivered."),
          },
        ]
      : []),
    {
      key: "fiscal",
      icon: ClipboardList,
      accent: ACTION_TONES.neutral,
      title: t("Recorded fiscal documents"),
      description: t("The tax documents you issued for this one outside the app."),
    },
    {
      key: "credit",
      icon: Undo2,
      accent: ACTION_TONES.warning,
      title: t("Issue credit note"),
      description: t("A numbered credit note that fully credits this document."),
      enabled: creditReason === undefined,
      reason: creditReason,
    },
  ];
  const record: typeof send = [
    {
      key: "remove",
      icon: Trash2,
      accent: ACTION_TONES.danger,
      title: t("Remove invoice"),
      description: t("Removes the saved document. You confirm before anything is deleted."),
    },
  ];

  const submit = () => {
    const selected = [...send, ...followUp, ...record].find((option) => option.key === selectedKey);
    if (!invoice || !selected || selected.enabled === false) return;
    onClose();
    onAction(selected.key, invoice);
  };

  return (
    <ActionsDialog
      open={invoice !== null}
      onClose={onClose}
      title={t("Document actions")}
      description={invoice ? `${invoiceDisplayNumber(invoice)} · ${invoice.customerSnapshot.name || "—"}` : undefined}
      sections={[
        { key: "send", title: t("For the customer"), options: send },
        { key: "follow-up", title: t("Follow-up"), options: followUp },
        { key: "record", title: t("Document"), options: record },
      ]}
      selectedKey={selectedKey}
      onSelect={setSelectedKey}
      onSubmit={submit}
      submitLabel={t("Continue")}
    />
  );
}
