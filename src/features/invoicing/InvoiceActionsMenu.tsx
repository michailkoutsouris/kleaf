import { DOCUMENT_ACTIONS } from "@/components/documents/DocumentActions";
import { ActionsMenu, type ActionsMenuOption } from "@/components/ui/actions-menu";
import { ClipboardTextIcon, TrashIcon, TruckIcon, ArrowCounterClockwiseIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import { documentKindTraits } from "@/shared/business-documents";
import { nextDeliveryStatus } from "@/shared/vocabularies";
import { isCancelledInvoice, isDraftInvoice } from "./invoice-document";
import { draftNotIssuedReason } from "./invoice-format";
import type { InvoiceRecord } from "./invoices-storage";

export type InvoiceAction = "print" | "email" | "delivery" | "fiscal" | "credit" | "remove";

interface InvoiceActionsMenuProps {
  invoice: InvoiceRecord;
  /** What a credit note already credits of it: all of it, or items that were returned. */
  credited: "all" | "returns" | undefined;
  /** Whether this document's PDF is being rendered (a save or an email draft is under way). */
  busy?: boolean;
  onAction: (action: InvoiceAction, invoice: InvoiceRecord) => void;
}

/**
 * What is done to a business document now and then. Its row keeps preview and
 * Save PDF (or Issue, on a draft) and lists the rest in this menu; an action
 * that does not apply stays listed with the reason.
 */
export function InvoiceActionsMenu({ invoice, credited, busy = false, onAction }: InvoiceActionsMenuProps) {
  const draft = isDraftInvoice(invoice);
  const cancelled = isCancelledInvoice(invoice);
  const traits = documentKindTraits(invoice.documentKind);
  const notIssued = draftNotIssuedReason(invoice);
  const creditReason = notIssued
    ?? (cancelled
      ? t("This document was cancelled.")
      : credited === "all"
        ? t("This document already has a credit note.")
        : credited === "returns"
          ? t("Returned items of it were credited. Credit more by recording what else came back.")
        : !traits.creditable
          ? t("Only an invoice or a receipt can be credited.")
          : undefined);

  const send: Array<ActionsMenuOption & { key: InvoiceAction }> = [
    {
      key: "print",
      icon: DOCUMENT_ACTIONS.print.icon,
      tone: "neutral",
      title: t(DOCUMENT_ACTIONS.print.label),
      description: t(DOCUMENT_ACTIONS.print.description),
      enabled: !draft,
      reason: notIssued,
    },
    {
      key: "email",
      icon: DOCUMENT_ACTIONS.email.icon,
      tone: "neutral",
      title: t(DOCUMENT_ACTIONS.email.label),
      description: t(DOCUMENT_ACTIONS.email.description),
      enabled: !draft && !busy,
      reason: notIssued ?? (busy ? t("The PDF is being prepared.") : undefined),
    },
  ];
  const followUp: typeof send = [
    ...(traits.tracksDelivery
      ? [
          {
            key: "delivery" as const,
            icon: TruckIcon,
            tone: "info" as const,
            title: t("Advance delivery status"),
            description: t("Move the delivery on: issued, in transit, delivered."),
            enabled: !draft && !cancelled && nextDeliveryStatus(invoice.deliveryDetails?.status ?? "issued") != null,
            reason: notIssued ?? (cancelled ? t("This document was cancelled.") : t("The goods were delivered.")),
          },
        ]
      : []),
    {
      key: "fiscal",
      icon: ClipboardTextIcon,
      tone: "neutral" as const,
      title: t("Recorded fiscal documents"),
      description: t("The tax documents you issued for this one outside the app."),
    },
    {
      key: "credit",
      icon: ArrowCounterClockwiseIcon,
      tone: "warning" as const,
      title: t("Issue credit note"),
      description: t("A numbered credit note that fully credits this document."),
      enabled: creditReason === undefined,
      reason: creditReason,
    },
  ];
  const record: typeof send = [
    {
      key: "remove",
      icon: TrashIcon,
      tone: "danger",
      title: t(RECORD_WORDING.invoice.delete),
      description: t("Removes the saved document. You confirm before anything is deleted."),
    },
  ];

  return (
    <ActionsMenu
      sections={[
        { key: "send", title: t("For the customer"), options: send },
        { key: "follow-up", title: t("Follow-up"), options: followUp },
        { key: "record", title: t("Document"), options: record },
      ]}
      onAction={(key) => onAction(key as InvoiceAction, invoice)}
    />
  );
}
