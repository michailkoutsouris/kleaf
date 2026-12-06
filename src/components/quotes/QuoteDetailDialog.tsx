import { useMemo } from "react";

import { QUOTE_STATUS_LABELS, QUOTE_STATUS_VARIANT } from "@/components/quotes/quote-status";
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
import { FieldSection } from "@/components/ui/field";
import { LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { FactList } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FlowArrow, X } from "@/components/ui/phosphor-icons";
import { formatDate } from "@/lib/formats";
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
        <FormDialogShell sensitive contentClassName="sm:max-w-3xl" allowDismiss>
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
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
      <FormDialogShell sensitive
        contentClassName="sm:max-w-3xl"
        allowDismiss
        title={
          <span className="inline-flex items-center gap-2">
            {view.id}
            <Badge variant={QUOTE_STATUS_VARIANT[status]}>
              {t(QUOTE_STATUS_LABELS[status])}
            </Badge>
          </span>
        }
        description={view.customerName ?? t("No customer")}
      >
        <div>
          {/* The validity notice it was issued with, as its PDF and printout carry it. */}
          {view.notice ? (
            <p className="mb-4 rounded-md border-hairline border-border bg-fill-sunken px-3 py-2 text-center text-control font-medium">
              {noticeText(view.notice, language)}
            </p>
          ) : null}

          <FieldSection title={t("Details")}>
            <FactList
              items={[
                { label: t("Customer"), value: view.customerName ?? t("No customer") },
                ...(customerEmail ? [{ label: t("Email"), value: customerEmail }] : []),
                ...(view.issueDate ? [{ label: t("Issue date"), value: formatDate(view.issueDate) }] : []),
                { label: t("Valid until"), value: view.validUntil ? formatDate(view.validUntil) : "—" },
                ...(view.acceptedSalePublicId
                  ? [{ label: t("Converted to sale"), value: <span className="font-mono">{view.acceptedSalePublicId}</span> }]
                  : []),
              ]}
            />
          </FieldSection>

          <FieldSection title={t("Items")} className="md:grid-cols-1">
            {items.length > 0 ? (
              <div className="kleaf-inset-list overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("Product")}</TableHead>
                      <TableHead className="text-right">{t("Quantity")}</TableHead>
                      <TableHead className="text-right">{t("Unit price")}</TableHead>
                      <TableHead className="text-right">{t("Discount")}</TableHead>
                      <TableHead className="text-right">{t("Line total")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((item, index) => {
                      const taxes = printedTaxes(item.taxes, language).label;
                      return (
                        <TableRow key={item.id ?? index}>
                          <TableCell>
                            <span className="font-medium">{item.name}</span>
                            {taxes ? <span className="text-muted-foreground"> · {taxes}</span> : null}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{item.quantity}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{money(item.unitPrice)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {item.discountAmount ? `−${money(item.discountAmount)}` : "—"}
                          </TableCell>
                          <TableCell className="text-right font-mono font-medium tabular-nums">{money(item.lineTotal)}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            ) : full === undefined ? (
              <div className="space-y-2" aria-busy="true">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
              </div>
            ) : (
              <p className="text-control text-muted-foreground">{t("No items on this quote.")}</p>
            )}

            <LineItemTotals>
              <LineItemTotalRow label={t("Subtotal")} value={money(view.subtotal)} />
              {view.discountAmount ? <LineItemTotalRow label={t("Discount")} value={`−${money(view.discountAmount)}`} /> : null}
              <LineItemTotalRow label={t("VAT")} value={money(view.vatAmount)} />
              <LineItemTotalRow total label={t("Total")} value={money(view.total)} />
            </LineItemTotals>
          </FieldSection>

          {view.notes ? (
            <FieldSection title={t("Notes")}>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">{view.notes}</p>
            </FieldSection>
          ) : null}

          {full ? (
            <FieldSection title={t("For the customer")}>
              <QuoteDocumentActions quote={{ ...view, items, customerEmail }} profile={profile} titles={settings?.documentTitles} />
            </FieldSection>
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
