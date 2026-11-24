import { useEffect, useState } from "react";

import {
  ACTION_ACCENTS,
  ActionsDialog,
  type ActionsDialogOption,
} from "@/components/ui/actions-dialog";
import {
  CheckCircle2,
  CircleOff,
  PaperPlaneRight,
} from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { type QuoteRecord, type QuoteStatus } from "@/lib/quotes-storage";

const STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
};
const STATUS_VARIANT: Record<
  QuoteStatus,
  "secondary" | "outline" | "destructive"
> = {
  draft: "outline",
  sent: "secondary",
  accepted: "secondary",
  declined: "destructive",
};

interface QuoteActionsDialogProps {
  open: boolean;
  onClose: () => void;
  /** Freshest list row — its status drives which actions are enabled. */
  quote: QuoteRecord | null;
  busy: boolean;
  onSend: (quote: QuoteRecord) => void;
  onAccept: (quote: QuoteRecord) => void;
  onDecline: (quote: QuoteRecord) => void;
}

export function QuoteActionsDialog({
  open,
  onClose,
  quote,
  busy,
  onSend,
  onAccept,
  onDecline,
}: QuoteActionsDialogProps) {
  // Pick one action, commit via the footer (universal actions-dialog format).
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    if (open) setSelectedKey(null);
  }, [open, quote?.id]);

  const status = quote?.status ?? "draft";
  const editable = status === "draft" || status === "sent";

  // Every lifecycle action stays visible in its natural order; unavailable ones
  // are disabled and explain why on screen rather than disappearing.
  const sentReason =
    status === "sent"
      ? t("This quote has already been sent.")
      : status === "accepted"
        ? t("This quote was converted to a sale.")
        : status === "declined"
          ? t("This quote was declined.")
          : undefined;
  const acceptReason =
    status === "accepted"
      ? quote?.acceptedSalePublicId
        ? `${t("Already converted to a sale.")} ${quote.acceptedSalePublicId}`
        : t("Already converted to a sale.")
      : status === "declined"
        ? t("This quote was declined.")
        : undefined;
  const declineReason =
    status === "accepted"
      ? t("This quote was accepted.")
      : status === "declined"
        ? t("This quote is already declined.")
        : undefined;

  const lifecycle: Array<ActionsDialogOption & { run: () => void }> = quote
    ? [
        {
          key: "send",
          icon: PaperPlaneRight,
          accent: ACTION_ACCENTS.sky,
          title: t("Mark as sent"),
          description: t("Record that you sent this quote to the customer."),
          enabled: status === "draft",
          reason: sentReason,
          run: () => onSend(quote),
        },
        {
          key: "accept",
          icon: CheckCircle2,
          accent: ACTION_ACCENTS.emerald,
          title: t("Accept & convert to sale"),
          description: t("Accept the quote and create a sale from its lines."),
          enabled: editable,
          reason: acceptReason,
          run: () => onAccept(quote),
        },
        {
          key: "decline",
          icon: CircleOff,
          accent: ACTION_ACCENTS.rose,
          title: t("Mark as declined"),
          description: t("Record that the customer declined this quote."),
          enabled: editable,
          reason: declineReason,
          run: () => onDecline(quote),
        },
      ]
    : [];

  const submit = () => {
    const selected = lifecycle.find((action) => action.key === selectedKey);
    if (selected && selected.enabled !== false) selected.run();
  };

  return (
    <ActionsDialog
      open={open}
      onClose={onClose}
      module="quotes"
      loading={!quote}
      busy={busy}
      title={t("Quote actions")}
      badge={
        quote
          ? { label: t(STATUS_LABELS[status]), variant: STATUS_VARIANT[status] }
          : undefined
      }
      description={quote?.id}
      aria-label={t("Quote actions")}
      sections={[
        { key: "lifecycle", title: t("Lifecycle"), options: lifecycle },
      ]}
      selectedKey={selectedKey}
      onSelect={setSelectedKey}
      onSubmit={submit}
    />
  );
}
