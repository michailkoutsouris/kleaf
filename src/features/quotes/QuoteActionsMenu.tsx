import { ActionsMenu, type ActionsMenuOption } from "@/components/ui/actions-menu";
import { CheckCircleIcon, ProhibitIcon, PaperPlaneRightIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { type QuoteRecord } from "./quotes-storage";
import { isQuoteOpen } from "./quote-status";
import { DEFAULT_QUOTE_STATUS } from "@/shared/vocabularies";


export type QuoteHandlers = {
  onSend: (quote: QuoteRecord) => void;
  onAccept: (quote: QuoteRecord) => void;
  onDecline: (quote: QuoteRecord) => void;
};

/** A quote's lifecycle actions, for its row's menu and its detail dialog's Actions. */
export function quoteLifecycle(quote: QuoteRecord | null, { onSend, onAccept, onDecline }: QuoteHandlers) {
  const status = quote?.status ?? DEFAULT_QUOTE_STATUS;
  const editable = isQuoteOpen(status);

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
        ? t("Already converted to sale {{sale}}.", { sale: quote.acceptedSalePublicId })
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

  const lifecycle: Array<ActionsMenuOption & { run: () => void }> = quote
    ? [
        {
          key: "send",
          icon: PaperPlaneRightIcon,
          tone: "info",
          title: t("Mark as sent"),
          description: t("Record that you sent this quote to the customer."),
          enabled: status === "draft",
          reason: sentReason,
          run: () => onSend(quote),
        },
        {
          key: "accept",
          icon: CheckCircleIcon,
          tone: "success",
          title: t("Accept & convert to sale"),
          description: t("Accept the quote and create a sale from its lines."),
          enabled: editable,
          reason: acceptReason,
          run: () => onAccept(quote),
        },
        {
          key: "decline",
          icon: ProhibitIcon,
          tone: "danger",
          title: t("Mark as declined"),
          description: t("Record that the customer declined this quote."),
          enabled: editable,
          reason: declineReason,
          run: () => onDecline(quote),
        },
      ]
    : [];
  const sections = [{ key: "lifecycle", title: t("Lifecycle"), options: lifecycle }];
  const run = (key: string) => lifecycle.find((action) => action.key === key)?.run();
  return { sections, run };
}

/** A quote's lifecycle actions in its row's menu; an action that does not apply says why. */
export function QuoteActionsMenu({ quote, busy, ...handlers }: QuoteHandlers & { quote: QuoteRecord; busy: boolean }) {
  const { sections, run } = quoteLifecycle(quote, handlers);
  return <ActionsMenu disabled={busy} sections={sections} onAction={run} />;
}
