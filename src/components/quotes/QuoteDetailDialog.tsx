import { useMemo } from "react";

import { Alert } from "@/components/ui/alert";
import { EmptyLine } from "@/components/ui/state";
import { QUOTE_STATUS } from "@/components/quotes/quote-status";
import { quoteLifecycle } from "@/components/quotes/QuoteActionsMenu";
import { DocumentActions } from "@/components/documents/DocumentActions";
import { noticeText, type DocumentTitles } from "@/shared/business-documents";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { FieldSection } from "@/components/ui/field";
import { LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { FactList } from "@/components/ui/page-header";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FlowArrowIcon, XIcon } from "@/components/ui/phosphor-icons";
import { formatDate } from "@/lib/formats";
import { t, useLanguage } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { quoteDisplayNumber, quoteDocument, type IssuerProfile } from "@/lib/quote-document";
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
      <FormDialogShell open={open} onClose={onClose} showsMoney size="3xl" allowDismiss>
        <LinesSkeleton count={3} />
        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            <XIcon />
            {t("Close")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    );
  }

  const status = view.status;

  // The sidecar Actions button opens the quote's lifecycle menu (the row's More actions);
  // an action the status does not allow stays listed with its reason.
  const lifecycle = quoteLifecycle(view, { onSend, onAccept, onDecline });
  const actions: SidecarAction[] = [
    {
      id: "actions",
      label: t("Actions"),
      icon: FlowArrowIcon,
      menu: { sections: lifecycle.sections, onAction: lifecycle.run, disabled: busy },
    },
  ];

  return (
    <FormDialogShell open={open} onClose={onClose} quickAdd={actions} showsMoney
      size="3xl"
      allowDismiss
      title={
        <span className="inline-flex items-center gap-2">
          {quoteDisplayNumber(view)}
          <Badge tone={QUOTE_STATUS.tone(status)}>{QUOTE_STATUS.label(status)}</Badge>
        </span>
      }
      description={view.customerName ?? t("No customer")}
    >
      <div>
        {/* The validity notice it was issued with, as its PDF and printout carry it. */}
        {view.notice ? (
          <Alert role="note" className="mb-4 text-center font-medium">
            {noticeText(view.notice, language)}
          </Alert>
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

        <FieldSection title={t("Items")} stacked>
          {items.length > 0 ? (
            <div className="kleaf-inset-list overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Product")}</TableHead>
                    <TableHead align="right">{t("Quantity")}</TableHead>
                    <TableHead align="right">{t("Unit price")}</TableHead>
                    <TableHead align="right">{t("Discount")}</TableHead>
                    <TableHead align="right">{t("Line total")}</TableHead>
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
                        <TableCell numeric>{item.quantity}</TableCell>
                        <TableCell numeric>{money(item.unitPrice)}</TableCell>
                        <TableCell numeric>
                          {item.discountAmount ? `−${money(item.discountAmount)}` : "—"}
                        </TableCell>
                        <TableCell numeric className="font-medium">{money(item.lineTotal)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : full === undefined ? (
            <LinesSkeleton count={2} />
          ) : (
            <EmptyLine>{t("No items on this quote.")}</EmptyLine>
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
            <DocumentActions label={t("For the customer")} document={quoteDocument({ ...view, items, customerEmail }, profile, settings?.documentTitles)} />
          </FieldSection>
        ) : null}
      </div>

      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          <XIcon />
          {t("Close")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}
