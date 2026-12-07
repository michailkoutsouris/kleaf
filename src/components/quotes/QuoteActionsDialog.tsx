import { useEffect, useState } from "react";

import { QUOTE_STATUS_LABELS, QUOTE_STATUS_VARIANT } from "@/components/quotes/quote-status";
import {
  ACTION_TONES,
  ActionsDialog,
  type ActionsDialogOption,
} from "@/components/ui/actions-dialog";
import { ActionsMenu } from "@/components/ui/actions-menu";
import {
  CheckCircle2,
  CircleOff,
  PaperPlaneRight,
} from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { type QuoteRecord, type QuoteStatus } from "@/lib/quotes-storage";


type QuoteHandlers = {
  onSend: (quote: QuoteRecord) => void;
  onAccept: (quote: QuoteRecord) => void;
  onDecline: (quote: QuoteRecord) => void;
};

/** A quote's lifecycle actions, for its row's menu and its detail dialog's Actions. */
function quoteLifecycle(quote: QuoteRecord | null, { onSend, onAccept, onDecline }: QuoteHandlers) {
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
          accent: ACTION_TONES.info,
          title: t("Mark as sent"),
          description: t("Record that you sent this quote to the customer."),
          enabled: status === "draft",
          reason: sentReason,
          run: () => onSend(quote),
        },
        {
          key: "accept",
          icon: CheckCircle2,
          accent: ACTION_TONES.success,
          title: t("Accept & convert to sale"),
          description: t("Accept the quote and create a sale from its lines."),
          enabled: editable,
          reason: acceptReason,
          run: () => onAccept(quote),
        },
        {
          key: "decline",
          icon: CircleOff,
          accent: ACTION_TONES.danger,
          title: t("Mark as declined"),
          description: t("Record that the customer declined this quote."),
          enabled: editable,
          reason: declineReason,
          run: () => onDecline(quote),
        },
      ]
    : [];
  return { status, lifecycle };
}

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

  const { status, lifecycle } = quoteLifecycle(quote, { onSend, onAccept, onDecline });

  const submit = () => {
    const selected = lifecycle.find((action) => action.key === selectedKey);
    if (selected && selected.enabled !== false) selected.run();
  };

  return (
    <ActionsDialog
      open={open}
      onClose={onClose}
      loading={!quote}
      busy={busy}
      title={t("Quote actions")}
      badge={
        quote
          ? { label: t(QUOTE_STATUS_LABELS[status]), variant: QUOTE_STATUS_VARIANT[status] }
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

/** A quote's lifecycle actions in its row's menu; an action that does not apply says why. */
export function QuoteActionsMenu({ quote, busy, ...handlers }: QuoteHandlers & { quote: QuoteRecord; busy: boolean }) {
  const { lifecycle } = quoteLifecycle(quote, handlers);
  return (
    <ActionsMenu
      disabled={busy}
      sections={[{ key: "lifecycle", title: t("Lifecycle"), options: lifecycle }]}
      onAction={(key) => lifecycle.find((action) => action.key === key)?.run()}
    />
  );
}
