import { useTileFilters, type TileFilters } from "@/components/ui/data-table/tile-filters";
import { useEffect, useMemo, useState, useCallback } from "react";
import { modulePath, useLinkedRecord } from "@/lib/modules";
import type { ColumnDef } from "@tanstack/react-table";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CalendarCheckIcon, CheckIcon, DownloadIcon, CoinsIcon, EyeIcon, FileTextIcon, InvoiceIcon, ReceiptIcon, UploadIcon } from "@/components/ui/phosphor-icons";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { InvoiceActionsMenu, type InvoiceAction } from "./InvoiceActionsMenu";
import { InvoicePreview } from "./InvoicePreview";
import { DOCUMENT_ACTIONS, useDocumentActions } from "@/components/documents/DocumentActions";
import { FiscalDocumentsDialog } from "./FiscalDocumentsDialog";
import { Badge, VocabularyBadge } from "@/components/ui/badge";
import { ServicePageShell } from "@/components/ServicePageShell";
import { FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableAmountText, DataTableCodeText, DataTableDateText, DataTablePlaceholder, DataTablePrimaryText, DataTableSecondaryText } from "@/components/ui/data-table-content";
import { DayBars, Sparkline } from "@/components/ui/metric-charts";
import { MetricTile, seriesPeriods } from "@/components/ui/metric-tile";
import { dailySeries, monthlySeries, monthToDate } from "@/lib/metric-series";
import { ZeroState } from "@/components/ui/state";
import { useSetPageActions } from "@/context/PageActionsContext";
import { AccountantExportDialog } from "./AccountantExportDialog";
import { useBusiness, useBusinessCurrency, useSettings } from "@/context/BusinessContext";
import { DAY_MONTH, NUMERIC_DATE, businessToday, csvAmount, formatDate, formatMoney, formatNumber, formatTotalsByCurrency, useDisplayMemo } from "@/lib/formats";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useRowDelete } from "@/hooks/use-row-delete";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { DELIVERY_STATUS } from "./invoice-format";
import { DOCUMENT_LANGUAGE_OPTIONS, INVOICE_DOCUMENT_KIND } from "@/components/documents/document-kinds";
import { invoiceCurrency, invoiceDisplayNumber, invoiceDocument, invoiceFileName, isCancelledInvoice, isDraftInvoice } from "./invoice-document";
import { issueFailureToast } from "./issue-failure";
import { t } from "@/lib/i18n";
import type { InvoiceSourceType } from "@/shared/vocabularies";
import type { InvoiceRecord } from "./invoices-storage";
import { createCreditNote, deleteInvoice, issueInvoice, updateDeliveryStatus } from "./invoices-storage";
import { nextDeliveryStatus } from "@/shared/vocabularies";
import { booksSign, documentKindTraits, inBooks } from "@/shared/business-documents";
import { api } from "@/lib/rpc-api";
import { errorToast } from "@/lib/errors";
import { useEventCallback } from "@/hooks/use-event-callback";
import { RECORD_WORDING } from "@/lib/record-wording";

const SOURCE_LABELS: Record<InvoiceSourceType, string> = {
  customer_sale: "Customer sale",
  vehicle_repair_order: "Repair order",
  vehicle_sale_listing: "Vehicle sale",
  vehicle_rental: "Vehicle rental",
  invoice_credit: "Credit note",
  sale_return: "Return",
  customer_sale_delivery: "Delivery note",
};

const INVOICE_STATUS_LABELS = { draft: "Draft", issued: "Issued", cancelled: "Cancelled" };

const invoiceStatus = (invoice: InvoiceRecord): keyof typeof INVOICE_STATUS_LABELS =>
  isCancelledInvoice(invoice) ? "cancelled" : isDraftInvoice(invoice) ? "draft" : "issued";

/** What the Drafts to issue tile, or a link to them, opens the list with (useTileFilters). */
const DRAFTS = [{ id: "status", value: ["draft"] }] satisfies TileFilters;

/** A document's total with its sign in the books: a credit note takes off what was invoiced. */
const signedTotal = (invoice: InvoiceRecord) => booksSign(invoice.documentKind) * invoice.totals.payableAmount;

/** Oldest first by issue date, then by when it was made (the table sorts it newest first). */
const byIssueDate = (left: InvoiceRecord, right: InvoiceRecord) =>
  (left.issueDate ?? "").localeCompare(right.issueDate ?? "") ||
  left.createdAt - right.createdAt;

const InvoicingPage = () => {
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const navigate = useNavigate();
  const [accountantOpen, setAccountantOpen] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRecord | null>(
    null,
  );
  const [pendingCredit, setPendingCredit] = useState<InvoiceRecord | null>(
    null,
  );
  const [crediting, setCrediting] = useState(false);
  const [issuing, setIssuing] = useState(false);
  // The document whose recorded fiscal documents are open.
  const [fiscalFor, setFiscalFor] = useState<InvoiceRecord | null>(null);

  const invoicesRead = useRpcQuery(api.invoices.listInvoices, {});
  const { data: invoicesData } = invoicesRead;

  // The bank account a payable document prints, with its RF reference.
  const { data: orgSettings } = useSettings();
  const paymentSettings = orgSettings?.payment ?? null;

  // Documents with a credit note that stands: of all of it, or of items that were returned.
  const creditedBy = useMemo(
    () =>
      new Map(
        (invoicesData ?? [])
          .filter((row) => row.documentKind === "credit_note" && row.cancelledAt == null)
          .map((row) => [row.relatedInvoiceId, row.sourceType === "sale_return" ? ("returns" as const) : ("all" as const)]),
      ),
    [invoicesData],
  );

  // Newest first, for the Drafts tile's list.
  const invoices = useMemo(
    () => [...((invoicesData ?? []) as InvoiceRecord[])].sort((left, right) => byIssueDate(right, left)),
    [invoicesData],
  );
  const hasResolved = invoicesData !== undefined;

  const { timeZone, countryAlpha2, documentLocale } = useBusiness();
  const metrics = useMemo(() => {
    // Amounts count what is in the books: no draft and nothing cancelled.
    const booked = invoices.filter(inBooks);
    // One total per currency: invoices in different currencies are never added together.
    const total = (documents: InvoiceRecord[]) =>
      formatTotalsByCurrency(documents.map((invoice) => ({ amount: signedTotal(invoice), currency: invoiceCurrency(invoice) })), businessCurrency);
    const month = businessToday(timeZone).slice(0, 7);
    // What still waits to be issued.
    const drafts = invoices.filter((invoice) => invoiceStatus(invoice) === "draft");
    const currencyOf = (invoice: InvoiceRecord) => invoiceCurrency(invoice) || businessCurrency;
    // A line of amounts only while every invoice is in one currency: amounts are never added across currencies.
    const oneCurrency = new Set(booked.map(currencyOf)).size <= 1;
    return {
      totalAmount: total(booked),
      monthAmount: total(booked.filter((invoice) => (invoice.issueDate ?? "").startsWith(month))),
      drafts,
      perDay: dailySeries(invoices, (invoice) => invoice.issueDate, { timeZone }),
      byMonth: monthlySeries(invoices, (invoice) => invoice.issueDate, { timeZone }),
      monthPerDay: oneCurrency
        ? monthToDate(dailySeries(booked, (invoice) => invoice.issueDate, { timeZone, value: (invoice) => signedTotal(invoice) || 0 }), businessToday(timeZone))
        : null,
    };
  }, [invoices, businessCurrency, timeZone]);

  const handlePreview = useEventCallback((invoice: InvoiceRecord) => setPreviewInvoice(invoice));
  // A link to one invoice (a toast, a notification, History) opens its preview.
  useLinkedRecord("invoicing", invoices, (invoice) => invoice.publicId, handlePreview);

  // Save PDF, Email draft and Print, from the row, its menu and the preview.
  const documents = useDocumentActions();
  /** The document as it prints. */
  const printed = useCallback((invoice: InvoiceRecord) => invoiceDocument(invoice, paymentSettings, documentLocale), [paymentSettings, documentLocale]);
  const preparing = useCallback((invoice: InvoiceRecord) => documents.busy?.fileName === invoiceFileName(invoice), [documents.busy]);

  const handleAdvanceDelivery = async (invoice: InvoiceRecord) => {
    const current = invoice.deliveryDetails?.status ?? "issued";
    const next = nextDeliveryStatus(current);
    if (!next) return;
    try {
      await updateDeliveryStatus(invoice.publicId, invoice.version, next);
      toast({
        title: t("Delivery status updated"),
        description: DELIVERY_STATUS.label(next),
        actions: [toastLinks.invoice(invoice.publicId)],
      });
    } catch (error) {
      errorToast(t("Couldn't update the delivery status"), error);
    }
  };

  const handleIssue = useEventCallback(async (invoice: InvoiceRecord) => {
    setIssuing(true);
    try {
      const saved = await issueInvoice(invoice.publicId, invoice.version);
      // Issued from its preview, it stays open there with its number, ready to be sent.
      setPreviewInvoice((open) => (open?.publicId === saved.publicId ? saved : open));
      toast({ title: t("Document issued"), description: invoiceDisplayNumber(saved), actions: [toastLinks.invoice(saved.publicId)] });
    } catch (error) {
      toast(issueFailureToast(t("Couldn't issue the document"), error, countryAlpha2));
    } finally {
      setIssuing(false);
    }
  });

  const handleCreditNote = async () => {
    if (!pendingCredit) return;
    setCrediting(true);
    try {
      const credit = await createCreditNote(pendingCredit.publicId);
      toast({
        title: t("Credit note issued"),
        description: invoiceDisplayNumber(credit),
        actions: [toastLinks.invoice(credit.publicId)],
      });
      setPendingCredit(null);
    } catch (error) {
      toast(issueFailureToast(t("Couldn't issue the credit note"), error, countryAlpha2));
    } finally {
      setCrediting(false);
    }
  };

  const remove = useRowDelete<InvoiceRecord>(
    invoices,
    (invoice, options) => deleteInvoice(invoice.publicId, options),
    { kind: "invoice", name: (invoice) => invoice.publicId },
  );
  const askDelete = remove.ask;

  /** One of a document's rarer actions, picked in its row's menu. */
  const handleAction = useEventCallback((action: InvoiceAction, invoice: InvoiceRecord) => {
    if (action === "print") void documents.print(printed(invoice));
    else if (action === "email") void documents.emailDraft(printed(invoice));
    else if (action === "delivery") void handleAdvanceDelivery(invoice);
    else if (action === "fiscal") setFiscalFor(invoice);
    else if (action === "credit") setPendingCredit(invoice);
    else askDelete(invoice);
  });

  useSetPageActions(
    <Button variant="ghost" onClick={() => setAccountantOpen(true)}>
      <UploadIcon />
      {t("Accountant export")}
    </Button>,
  );

  const invoiceColumns = useDisplayMemo<ColumnDef<InvoiceRecord>[]>(
    () => [
      {
        id: "invoice",
        accessorKey: "publicId",
        cell: ({ row }) => {
          const invoice = row.original;
          return (
            <span className="flex items-center gap-2">
              <DataTableCodeText className="text-foreground">
                {invoiceDisplayNumber(invoice)}
              </DataTableCodeText>
              {/* A draft is the one status that waits on the owner. */}
              {isDraftInvoice(invoice) ? <Badge>{t("Draft")}</Badge> : null}
              {isCancelledInvoice(invoice) ? (
                <Badge tone="danger">{t("Cancelled")}</Badge>
              ) : null}
              {documentKindTraits(invoice.documentKind).tracksDelivery ? (
                <VocabularyBadge vocabulary={DELIVERY_STATUS} value={invoice.deliveryDetails?.status ?? "issued"} />
              ) : null}
            </span>
          );
        },
        enableHiding: false,
        meta: {
          label: t("Invoice"),
          variant: "text",
          search: (invoice) => [
            invoice.publicId,
            invoice.documentNumber,
            invoice.sourceId,
            invoice.sourceSaleId,
            invoice.labels.title,
            invoice.customerSnapshot.name,
            invoice.issuerSnapshot.name,
            SOURCE_LABELS[invoice.sourceType],
          ],
          placeholder: t(RECORD_WORDING.invoice.search),
        },
      },
      {
        // What the document is, as it titles itself in its own language.
        id: "documentKind",
        accessorFn: (invoice) => invoice.documentKind,
        // Short in the header, whole in the filter.
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Document")} />,
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.labels.title}</DataTablePrimaryText>
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Document kind"),
          variant: "multiSelect",
          options: INVOICE_DOCUMENT_KIND.options(),
        },
        enableSorting: false,
      },
      {
        // Shown as the number's badge; here for the filter alone.
        id: "status",
        accessorFn: invoiceStatus,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: Object.entries(INVOICE_STATUS_LABELS).map(([value, label]) => ({ value, label: t(label) })),
        },
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: "customer",
        accessorFn: (invoice) => invoice.customerSnapshot.name || "",
        cell: ({ row }) => (
          row.original.customerSnapshot.name ? (
            <DataTablePrimaryText>{row.original.customerSnapshot.name}</DataTablePrimaryText>
          ) : (
            <DataTablePlaceholder />
          )
        ),
        meta: { label: t("Customer") },
      },
      {
        // The visible "source" column sorts on a composite value, so the
        // exact-match facet needs its own bare sourceType accessor.
        id: "sourceType",
        accessorFn: (invoice) => invoice.sourceType,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Source"),
          variant: "multiSelect",
          options: Object.entries(SOURCE_LABELS).map(([value, label]) => ({
            value,
            label: t(label),
          })),
        },
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: "source",
        accessorFn: (invoice) => `${invoice.sourceType} ${invoice.sourceId}`,
        cell: ({ row }) => (
          <span className="flex items-baseline gap-1.5">
            <DataTableSecondaryText>{t(SOURCE_LABELS[row.original.sourceType])}</DataTableSecondaryText>
            <DataTableCodeText>{row.original.sourceId}</DataTableCodeText>
          </span>
        ),
        meta: { label: t("Source") },
      },
      {
        id: "issueDate",
        accessorKey: "issueDate",
        sortingFn: (a, b) => byIssueDate(a.original, b.original),
        cell: ({ row }) => (
          <DataTableDateText>{formatDate(row.original.issueDate, NUMERIC_DATE)}</DataTableDateText>
        ),
        meta: { label: t("Issue date") },
      },
      {
        // Hidden until asked for (Columns); it is changed in the document's preview.
        id: "language",
        accessorFn: (invoice) => invoice.language,
        cell: ({ getValue }) => (
          <DataTableSecondaryText>
            {DOCUMENT_LANGUAGE_OPTIONS.find((option) => option.value === getValue<string>())?.label ?? getValue<string>()}
          </DataTableSecondaryText>
        ),
        // Matches the language shown, including one picked while its change saves.
        filterFn: arrIncludesExact,
        meta: {
          label: t("Language"),
          variant: "multiSelect",
          options: DOCUMENT_LANGUAGE_OPTIONS,
        },
      },
      {
        id: "amount",
        accessorFn: signedTotal,
        cell: ({ row }) => {
          const invoice = row.original;
          return (
            <DataTableAmountText>
              {formatMoney(signedTotal(invoice), invoiceCurrency(invoice))}
            </DataTableAmountText>
          );
        },
        meta: {
          label: t("Amount"),
          align: "right",
          money: true,
          exportValue: (invoice) => csvAmount(signedTotal(invoice), invoiceCurrency(invoice)),
        },
      },
      rowActionsColumn<InvoiceRecord>(
        (invoice) => {
          // A draft goes to the customer once it is issued.
          const draft = isDraftInvoice(invoice);
          return (
            <>
              <IconActionButton aria-label={t("Preview invoice")} onClick={() => handlePreview(invoice)}>
                <EyeIcon />
              </IconActionButton>
              {/* The row's next step: a draft is issued, an issued document is saved as its PDF. */}
              {draft ? (
                <IconActionButton holdToConfirm holdLabel={t("Hold to issue")} onClick={() => void handleIssue(invoice)} disabled={isCancelledInvoice(invoice)}>
                  <CheckIcon />
                </IconActionButton>
              ) : (
                <IconActionButton aria-label={t(DOCUMENT_ACTIONS.pdf.label)} onClick={() => void documents.savePdf(printed(invoice))} disabled={preparing(invoice)}>
                  <DownloadIcon />
                </IconActionButton>
              )}
              <InvoiceActionsMenu
                invoice={invoice}
                credited={creditedBy.get(invoice.publicId)}
                busy={preparing(invoice)}
                onAction={handleAction}
              />
            </>
          );
        },
        { buttons: 3 },
      ),
    ],
    // Everything the cells' handlers read, so they act on the current state.
    [creditedBy, documents, handleAction, handleIssue, handlePreview, preparing, printed],
  );

  const invoiceTable = useDataTable({
    data: invoices,
    columns: invoiceColumns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "issueDate", desc: true }],
      columnVisibility: { status: false, sourceType: false, language: false },
    },
  });
  // The Drafts tile opens the list below on the drafts, the others the whole of it.
  const tiles = useTileFilters();
  // So does the notice of several drafts (toastLinks.invoiceDrafts), once: its parameter is dropped.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedToDrafts = searchParams.get("status") === "draft";
  const showDrafts = useEventCallback(() => {
    tiles.show(DRAFTS);
    setSearchParams((params) => {
      params.delete("status");
      return params;
    }, { replace: true });
  });
  useEffect(() => {
    if (linkedToDrafts) showDrafts();
  }, [linkedToDrafts, showDrafts]);
  return (
    <>
      <ServicePageShell
        module="invoicing"
        reads={[invoicesRead]}
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="hero"
              title={t("Invoiced this month")}
              value={metrics.monthAmount}
              chart={metrics.monthPerDay ? <Sparkline values={metrics.monthPerDay} /> : undefined}
              icon={CalendarCheckIcon}
              onSelect={() => tiles.show()}
            />
            <MetricTile
              title={t("Generated invoices")}
              periods={{
                all: {
                  value: formatNumber(invoices.length),
                  hint: t("By month"),
                  chart: <DayBars values={metrics.byMonth.slice(-12)} />,
                },
                // Invoices issued in the period, by issue date.
                ...seriesPeriods(metrics.perDay, { format: (value) => formatNumber(value) }),
              }}
              icon={InvoiceIcon}
              onSelect={() => tiles.show()}
            />
            <MetricTile
              title={t("Total invoiced")}
              value={metrics.totalAmount}
              icon={CoinsIcon}
              onSelect={() => tiles.show()}
            />
            <MetricTile
              variant="attention"
              title={t("Drafts to issue")}
              value={formatNumber(metrics.drafts.length)}
              items={metrics.drafts.map((invoice) => ({
                key: invoice.publicId,
                label: invoice.customerSnapshot.name || "—",
                detail: formatDate(invoice.issueDate, DAY_MONTH),
              }))}
              icon={FileTextIcon}
              onSelect={() => tiles.show(DRAFTS)}
            />
          </div>
        }
      >
        {hasResolved && invoices.length === 0 ? (
          <ZeroState
            icon={<StaticModuleIcon module="invoicing" />}
            title={t("No invoices yet")}
            description={t(
              "Send a sale, repair order, vehicle sale or rental for invoicing to generate the first invoice.",
            )}
            action={
              <Button variant="outline" onClick={() => navigate(modulePath("sales"))}>
                <ReceiptIcon />
                {t("Go to sales")}
              </Button>
            }
          />
        ) : (
          <DataTable
            table={invoiceTable}
            filterRequest={tiles.requested()}
            pendingRowIds={remove.pendingRowIds}
            onRowClick={handlePreview}
          >
            <DataTableToolbar table={invoiceTable} exportName="invoices" />
          </DataTable>
        )}
      </ServicePageShell>
      <AccountantExportDialog open={accountantOpen} onClose={() => setAccountantOpen(false)} />
      {fiscalFor ? (
        <FiscalDocumentsDialog
          open
          onClose={() => setFiscalFor(null)}
          target={{ invoiceId: fiscalFor.publicId }}
          subject={invoiceDisplayNumber(fiscalFor)}
        />
      ) : null}

        {previewInvoice ? (
          <FormDialogShell
            open
            onClose={() => setPreviewInvoice(null)}
            showsMoney
            title={t("Invoice preview")}
            description={invoiceDisplayNumber(previewInvoice)}
            size="4xl"
            bodyClassName="gap-4"
            scrollBody
            allowDismiss
          >
            <InvoicePreview invoice={previewInvoice} onSaved={setPreviewInvoice}>
              {invoiceStatus(previewInvoice) === "draft" ? (
                <Button holdToConfirm holdLabel={t("Hold to issue")} loading={issuing} onClick={() => void handleIssue(previewInvoice)}>
                  <CheckIcon />
                </Button>
              ) : null}
            </InvoicePreview>
          </FormDialogShell>
        ) : null}

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(RECORD_WORDING.invoice.delete)}
        description={t("This removes the generated invoice snapshot. The source transaction stays unchanged.")}
      />

      {documents.sheet}

      <ConfirmDialog
        open={Boolean(pendingCredit)}
        onClose={() => setPendingCredit(null)}
        size="xl"
        title={t("Issue credit note")}
        description={t(
          "A numbered credit note will be issued that fully credits this document. This is a legal document — it can be cancelled afterwards but not edited.",
        )}
        confirmLabel={t("Hold to issue credit note")}
        confirmIcon={<ReceiptIcon />}
        onConfirm={() => void handleCreditNote()}
        loading={crediting}
      >
        {pendingCredit ? (
          <p className="text-sm font-medium text-foreground">
            {invoiceDisplayNumber(pendingCredit)}
          </p>
        ) : null}
      </ConfirmDialog>
    </>
  );
};

export default InvoicingPage;
