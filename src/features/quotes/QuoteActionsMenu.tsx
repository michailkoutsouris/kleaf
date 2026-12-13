import { ActionsMenu, type ActionsMenuOption } from "@/components/ui/actions-menu";
import { CheckCircleIcon, ProhibitIcon, PaperPlaneRightIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { type QuoteRecord } from "./quotes-storage";
import { DEFAULT_QUOTE_STATUS, QUOTE_MACHINE, type QuoteStatus } from "@/shared/vocabularies";
import { statusMove } from "@/shared/vocabulary";


export type QuoteHandlers = {
  onSend: (quote: QuoteRecord) => void;
  onAccept: (quote: QuoteRecord) => void;
  onDecline: (quote: QuoteRecord) => void;
};

/** Why QUOTE_MACHINE does not allow moving `quote` to `target`, for the disabled menu item. */
function disabledReason(
  quote: QuoteRecord,
  status: QuoteStatus,
  target: QuoteStatus,
  move: ReturnType<typeof statusMove>,
): string | undefined {
  if (target === "sent") {
    if (move === "same") return t("This quote has already been sent.");
    return status === "accepted" ? t("This quote was converted to a sale.") : t("This quote was declined.");
  }
  if (target === "accepted") {
    if (move === "same") {
      return quote.acceptedSaleId
        ? t("Already converted to sale {{sale}}.", { sale: quote.acceptedSaleId })
        : t("Already converted to a sale.");
    }
    return t("This quote was declined.");
  }
  if (move === "same") return t("This quote is already declined.");
  return t("This quote was accepted.");
}

/** A quote's lifecycle actions, for its row's menu and its detail dialog's Actions. */
export function quoteLifecycle(quote: QuoteRecord | null, { onSend, onAccept, onDecline }: QuoteHandlers) {
  const status = quote?.status ?? DEFAULT_QUOTE_STATUS;

  const action = (
    target: QuoteStatus,
    expected: "move" | "action",
    spec: Omit<ActionsMenuOption, "enabled" | "reason"> & { run: () => void },
  ): ActionsMenuOption & { run: () => void } => {
    const move = statusMove(QUOTE_MACHINE, status, target);
    const enabled = move === expected;
    return {
      ...spec,
      enabled,
      reason: enabled || !quote ? undefined : disabledReason(quote, status, target, move),
    };
  };

  // Every lifecycle action stays visible in its natural order; unavailable ones
  // are disabled and explain why on screen rather than disappearing.
  const lifecycle: Array<ActionsMenuOption & { run: () => void }> = quote
    ? [
        action("sent", "move", {
          key: "send",
          icon: PaperPlaneRightIcon,
          tone: "info",
          title: t("Mark as sent"),
          description: t("Record that you sent this quote to the customer."),
          run: () => onSend(quote),
        }),
        action("accepted", "action", {
          key: "accept",
          icon: CheckCircleIcon,
          tone: "success",
          title: t("Accept & convert to sale"),
          description: t("Accept the quote and create a sale from its lines."),
          run: () => onAccept(quote),
        }),
        action("declined", "move", {
          key: "decline",
          icon: ProhibitIcon,
          tone: "danger",
          title: t("Mark as declined"),
          description: t("Record that the customer declined this quote."),
          run: () => onDecline(quote),
        }),
      ]
    : [];
  const sections = [{ key: "lifecycle", title: t("Lifecycle"), options: lifecycle }];
  const run = (key: string) => lifecycle.find((entry) => entry.key === key)?.run();
  return { sections, run };
}

/** A quote's lifecycle actions in its row's menu; an action that does not apply says why. */
export function QuoteActionsMenu({ quote, busy, ...handlers }: QuoteHandlers & { quote: QuoteRecord; busy: boolean }) {
  const { sections, run } = quoteLifecycle(quote, handlers);
  return <ActionsMenu disabled={busy} sections={sections} onAction={run} />;
}
