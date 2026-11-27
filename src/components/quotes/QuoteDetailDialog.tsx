import { useMemo } from "react";

import { QuoteActionsDialog } from "@/components/quotes/QuoteActionsDialog";
import { QuoteDocumentActions } from "@/components/quotes/QuoteDocumentActions";
import { noticeText, type DocumentTitles } from "@/shared/business-documents";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { SummaryStack, SummaryStackRow } from "@/components/ui/summary-stack";
import { FlowArrow, X } from "@/components/ui/phosphor-icons";
import { t, useLanguage } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { IssuerProfile } from "@/lib/quote-document";
import {
  type QuoteRecord,
  type QuoteStatus,
} from "@/lib/quotes-storage";
import { formatMoney } from "@/shared/currency";
import { printedTaxes } from "@/shared/tax-engine";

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

interface QuoteDetailDialogProps {
  open: boolean;
  onClose: () => void;
  /** The list-row summary — paints the header instantly while the full quote
   *  (with line items) loads. */
  quote: QuoteRecord | null;
  /** When true (editor), the Actions dialog is offered as a sidecar button. */
  busy: boolean;
  onSend: (quote: QuoteRecord) => void;
  onAccept: (quote: QuoteRecord) => void;
  onDecline: (quote: QuoteRecord) => void;
}

// Read-only overview of a quote. The body only showcases information; actions
// are reached via the Actions sidecar button (editors) or the row.
export function QuoteDetailDialog({
  open,
  onClose,
  quote,
  busy,
  onSend,
  onAccept,
  onDecline,
}: QuoteDetailDialogProps) {

  // Fetch the full quote (line items + email are omitted from listQuotes) once
  // open, for its items and email; status and totals come from the list row.
  const { data: full } = useRpcQuery<QuoteRecord | null>(
    api.quotes.getQuote,
    { id: quote?.id },
    { enabled: open && Boolean(quote?.id) },
  );

  // The issuer details the quote's PDF, email draft and printout carry.
  const { data: profile } = useRpcQuery<IssuerProfile | null>(
    api.businessProfile.getBusinessProfile,
    {},
    { enabled: open },
  );

  // The document titles (the country preset's) the quote's title comes from.
  const { data: settings } = useRpcQuery<{ documentTitles?: DocumentTitles | null }>(
    api.settings.getSettings,
    {},
    { enabled: open },
  );

  const language = useLanguage();

  // The live list row (`quote`) is the freshest snapshot — its status flips in
  // place after Mark as sent / decline because listQuotes IS invalidated.
  const view = quote;
  const items = useMemo(() => full?.items ?? [], [full]);
  const customerEmail = full?.customerEmail ?? view?.customerEmail;

  const money = (value: number) =>
    formatMoney(value, view?.currency);

  if (!quote || !view) {
    return (
      <DialogSidecarHost
        open={open}
        onOpenChange={(o) => (!o ? onClose() : undefined)}
        actions={[]}
      >
        <FormDialogShell module="quotes" contentClassName="sm:max-w-2xl" allowDismiss>
          <div className="korvin-dialog-empty p-6 text-sm">{t("Loading…")}</div>
          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <X />
              {t("Close")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </DialogSidecarHost>
    );
  }

  const status = view.status;

  // Offer the Actions dialog as a sidecar button. The Actions dialog itself
  // disables options that the current status doesn't support (they stay
  // visible with their reason).
  const actions: SidecarAction[] = [
    {
      id: "actions",
      label: t("Actions"),
      icon: FlowArrow,
      render: ({ close }) => (
        <QuoteActionsDialog
          open
          onClose={close}
          quote={view}
          busy={busy}
          onSend={onSend}
          onAccept={onAccept}
          onDecline={onDecline}
        />
      ),
    },
  ];

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      actions={actions}
    >
      <FormDialogShell
        module="quotes"
        contentClassName="sm:max-w-2xl"
        allowDismiss
        title={
          <span className="inline-flex items-center gap-2">
            {view.id}
            <Badge variant={STATUS_VARIANT[status]}>
              {t(STATUS_LABELS[status])}
            </Badge>
          </span>
        }
        description={view.customerName ?? t("No customer")}
      >
        <div className="space-y-6">
          {/* The validity notice it was issued with, as its PDF and printout carry it. */}
          {view.notice ? (
            <p className="korvin-dialog-surface p-4 text-center text-sm font-semibold">{noticeText(view.notice, language)}</p>
          ) : null}

          {/* Meta */}
          <div className="korvin-dialog-surface p-4">
            <SummaryStack>
              <SummaryStackRow
                label={t("Customer")}
                value={view.customerName ?? t("No customer")}
                labelClassName="text-muted-foreground"
                valueClassName="font-medium"
              />
              {customerEmail ? (
                <SummaryStackRow
                  label={t("Email")}
                  value={customerEmail}
                  labelClassName="text-muted-foreground"
                />
              ) : null}
              {view.issueDate ? (
                <SummaryStackRow
                  label={t("Issue date")}
                  value={view.issueDate}
                  labelClassName="text-muted-foreground"
                />
              ) : null}
              <SummaryStackRow
                label={t("Valid until")}
                value={view.validUntil ?? "—"}
                labelClassName="text-muted-foreground"
              />
              {view.acceptedSalePublicId ? (
                <SummaryStackRow
                  label={t("Converted to sale")}
                  value={view.acceptedSalePublicId}
                  labelClassName="text-muted-foreground"
                  valueClassName="font-medium"
                />
              ) : null}
            </SummaryStack>
          </div>

          {/* Line items */}
          <div className="space-y-2">
            <div className="korvin-eyebrow">{t("Items")}</div>
            {items.length > 0 ? (
              <div className="space-y-2">
                {items.map((item, index) => (
                  <div
                    key={item.id ?? index}
                    className="korvin-panel flex items-start justify-between gap-4 p-4"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">
                        {item.name}
                      </div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {item.quantity} × {money(item.unitPrice)}
                        {item.discountAmount
                          ? ` · −${money(item.discountAmount)}`
                          : ""}
                        {[printedTaxes(item.taxes, language).label].filter(Boolean).map((label) => ` · ${label}`)}
                      </div>
                    </div>
                    <div className="whitespace-nowrap text-sm font-medium tabular-nums">
                      {money(item.lineTotal)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="korvin-dialog-empty p-4 text-sm">
                {full === undefined ? t("Loading…") : t("No items on this quote.")}
              </div>
            )}
          </div>

          {/* Totals */}
          <div className="korvin-dialog-surface p-4">
            <SummaryStack>
              <SummaryStackRow
                label={t("Subtotal")}
                value={money(view.subtotal)}
                labelClassName="text-muted-foreground"
                valueClassName="tabular-nums"
              />
              {view.discountAmount ? (
                <SummaryStackRow
                  label={t("Discount")}
                  value={`−${money(view.discountAmount)}`}
                  labelClassName="text-muted-foreground"
                  valueClassName="tabular-nums"
                />
              ) : null}
              <SummaryStackRow
                label={t("VAT")}
                value={money(view.vatAmount)}
                labelClassName="text-muted-foreground"
                valueClassName="tabular-nums"
              />
              <SummaryStackRow
                label={<span className="font-semibold">{t("Total")}</span>}
                value={
                  <span className="text-lg font-semibold tabular-nums">
                    {money(view.total)}
                  </span>
                }
              />
            </SummaryStack>
          </div>

          {view.notes ? (
            <div className="space-y-2">
              <div className="korvin-eyebrow">{t("Notes")}</div>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                {view.notes}
              </p>
            </div>
          ) : null}

          {full ? (
            <QuoteDocumentActions quote={{ ...view, items, customerEmail }} profile={profile} titles={settings?.documentTitles} />
          ) : null}
        </div>

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            <X />
            {t("Close")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </DialogSidecarHost>
  );
}
