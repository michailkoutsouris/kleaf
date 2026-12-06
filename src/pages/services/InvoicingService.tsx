import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  CalendarCheck,
  Check,
  Download,
  Coins,
  Eye,
  FileText,
  Invoice,
  MoreHorizontal,
  Receipt,
  Upload,
  X,
} from "@/components/ui/phosphor-icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { InvoiceActionsDialog } from "@/components/invoicing/InvoiceActionsDialog";
import InvoicePreview from "@/components/invoicing/InvoicePreview";
import { blockedByDiscreetMode } from "@/lib/discreet-mode";
import { FiscalDocumentsDialog } from "@/components/fiscal-documents/FiscalDocumentsDialog";
import { Badge } from "@/components/ui/badge";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { Dialog } from "@/components/ui/dialog";
import { DayBars, Sparkline } from "@/components/ui/metric-charts";
import { MetricTile, seriesPeriods } from "@/components/ui/metric-tile";
import { dailySeries, monthlySeries, monthToDate } from "@/lib/metric-series";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StaleDataNotice } from "@/components/ui/state";
import { useSetPageActions } from "@/context/PageActionsContext";
import { AccountantExportDialog } from "@/components/invoicing/AccountantExportDialog";
import { businessToday, formatDate, formatNumber, useBusinessTimeZone } from "@/lib/formats";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useToast } from "@/hooks/use-toast";
import { retryAction, toastLinks } from "@/lib/toast-actions";
import { downloadBlob } from "@/lib/csv-export";
import { desktop, desktopErrorText, mailtoHref, succeeded } from "@/lib/desktop";
import { DOCUMENT_KIND_LABELS, formatInvoiceDate, formatInvoiceMoney, getInvoiceFileName, invoiceEmailDraft } from "@/lib/invoice-format";
import { issueFailureToast } from "@/components/invoicing/issue-failure";
import { formatTotalsByCurrency } from "@/shared/currency";
import { t } from "@/lib/i18n";
import type {
  InvoiceLanguage,
  InvoiceRecord,
  InvoiceSourceType,
} from "@/lib/invoices-storage";
import {
  createCreditNote,
  deleteInvoice,
  invoiceDisplayNumber,
  issueInvoice,
  updateDeliveryStatus,
  updateInvoiceLanguage,
  type DeliveryStatus,
} from "@/lib/invoices-storage";

const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  issued: "Issued",
  in_transit: "In transit",
  delivered: "Delivered",
};

const NEXT_DELIVERY_STATUS: Record<DeliveryStatus, DeliveryStatus | null> = {
  issued: "in_transit",
  in_transit: "delivered",
  delivered: null,
};
import { api } from "@/lib/rpc-api";
import type { PaymentSettings } from "@/lib/payment-details";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { DOCUMENT_LANGUAGE_OPTIONS } from "@/lib/invoice-format";

const SOURCE_LABELS: Record<InvoiceSourceType, string> = {
  customer_sale: "Customer sale",
  vehicle_repair_order: "Repair order",
  vehicle_sale_listing: "Vehicle sale",
  vehicle_rental: "Vehicle rental",
  invoice_credit: "Credit note",
  customer_sale_delivery: "Delivery note",
};

const InvoicingService = () => {
  const { currencyCode: businessCurrency } = useOrganizationCurrency();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [languageOverrides, setLanguageOverrides] = useState<
    Record<string, InvoiceLanguage>
  >({});
  const [languageUpdatingId, setLanguageUpdatingId] = useState<string | null>(
    null,
  );
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [accountantOpen, setAccountantOpen] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRecord | null>(
    null,
  );
  const [pendingDelete, setPendingDelete] = useState<InvoiceRecord | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [pendingCredit, setPendingCredit] = useState<InvoiceRecord | null>(
    null,
  );
  const [crediting, setCrediting] = useState(false);
  // The document whose recorded fiscal documents are open.
  const [fiscalFor, setFiscalFor] = useState<InvoiceRecord | null>(null);
  // The document whose rarer actions are open.
  const [actionsFor, setActionsFor] = useState<InvoiceRecord | null>(null);
  // The document being removed steps back in the table until the list is read again.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());
  // The document on the print sheet: Chromium's print path shows it alone.
  const [printing, setPrinting] = useState<InvoiceRecord | null>(null);

  useEffect(() => {
    document.title = `kleaf - ${t("Invoicing")}`;
  }, []);

  useEffect(() => {
    if (!printing) return;
    window.print(); // the sheet below is on the page now
    setPrinting(null);
  }, [printing]);

  const {
    data: invoicesData,
    isPending: isInitialLoading,
    error: invoicesError,
    refetch: reloadInvoices,
  } = useRpcQuery<InvoiceRecord[]>(api.invoices.listInvoices, {});

  // Org payment identifiers (IRIS/SEPA QR + RF reference on documents).
  const { data: orgSettings } = useRpcQuery<{
    payment?: PaymentSettings | null;
  }>(api.settings.getSettings, {});
  const paymentSettings = orgSettings?.payment ?? null;

  // Documents that already have an active credit note (one πιστωτικό per doc).
  const creditedPublicIds = useMemo(
    () =>
      new Set(
        (invoicesData ?? [])
          .filter((row) => row.documentKind === "credit_note")
          .map((row) => row.relatedInvoicePublicId)
          .filter(Boolean),
      ),
    [invoicesData],
  );

  const invoices = useMemo(
    () =>
      [...((invoicesData ?? []) as InvoiceRecord[])].sort((left, right) => {
        const dateCompare = (right.issueDate ?? "").localeCompare(
          left.issueDate ?? "",
        );
        if (dateCompare !== 0) return dateCompare;
        return Number(right.createdAt ?? 0) - Number(left.createdAt ?? 0);
      }),
    [invoicesData],
  );
  const selectedPublicId = searchParams.get("invoice");
  const hasResolved = invoicesData !== undefined;

  // The language picked while its change is saving; the wording comes from the saved document.
  const getDisplayInvoice = (invoice: InvoiceRecord): InvoiceRecord => ({
    ...invoice,
    language: languageOverrides[invoice.publicId] ?? invoice.language,
  });

  const businessTimeZone = useBusinessTimeZone(); // memo key: today is this zone's
  const metrics = useMemo(() => {
    // One total per currency: invoices in different currencies are never added together.
    const totalAmount = formatTotalsByCurrency(
      invoices.map((invoice) => ({
        amount: invoice.totals.payableAmount,
        currency: invoice.totals.currency || invoice.currency,
      })),
      businessCurrency,
    );
    const month = businessToday().slice(0, 7);
    const monthAmount = formatTotalsByCurrency(
      invoices
        .filter((invoice) => (invoice.issueDate ?? "").startsWith(month))
        .map((invoice) => ({
          amount: invoice.totals.payableAmount,
          currency: invoice.totals.currency || invoice.currency,
        })),
      businessCurrency,
    );
    // What still waits to be issued.
    const drafts = invoices.filter((invoice) => invoice.documentNumber == null && invoice.cancelledAt == null);
    const currencyOf = (invoice: InvoiceRecord) => invoice.totals.currency || invoice.currency || businessCurrency;
    // A line of amounts only while every invoice is in one currency: amounts are never added across currencies.
    const oneCurrency = new Set(invoices.map(currencyOf)).size <= 1;
    return {
      totalAmount,
      monthAmount,
      drafts,
      perDay: dailySeries(invoices, (invoice) => invoice.issueDate),
      byMonth: monthlySeries(invoices, (invoice) => invoice.issueDate),
      monthPerDay: oneCurrency
        ? monthToDate(dailySeries(invoices, (invoice) => invoice.issueDate, (invoice) => Number(invoice.totals.payableAmount) || 0))
        : null,
    };
  }, [invoices, businessCurrency, businessTimeZone]);

  const handlePreview = (invoice: InvoiceRecord) => {
    const displayInvoice = getDisplayInvoice(invoice);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("invoice", invoice.publicId);
    setSearchParams(nextParams, { replace: true });
    setPreviewInvoice(displayInvoice);
  };

  /** Renders the document's PDF (with its payment QR when one applies) and hands it to `work`. */
  const withPdf = async (
    invoice: InvoiceRecord,
    failure: string,
    work: (pdf: Blob, shown: InvoiceRecord) => Promise<void> | void,
  ) => {
    if (blockedByDiscreetMode()) return;
    const displayInvoice = getDisplayInvoice(invoice);
    setDownloadingId(invoice.publicId);
    try {
      const { renderDocumentPdf } = await import("@/components/invoicing/VercelLightInvoicePdf");
      await work(await renderDocumentPdf(displayInvoice, paymentSettings), displayInvoice);
    } catch (error) {
      toast({
        title: failure,
        description: error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
        actions: [retryAction(() => void withPdf(invoice, failure, work))],
      });
    } finally {
      setDownloadingId(null);
    }
  };

  // A download: the desktop app saves it through a native save dialog.
  const handleDownload = (invoice: InvoiceRecord) =>
    withPdf(invoice, t("Couldn't download invoice"), (pdf, shown) =>
      downloadBlob(getInvoiceFileName(shown), pdf),
    );

  // The desktop app saves the PDF, opens a mailto draft and reveals the file to attach. Nothing is sent.
  const handleEmailDraft = (invoice: InvoiceRecord) =>
    withPdf(invoice, t("Couldn't open the email draft"), async (pdf, shown) => {
      const draft = invoiceEmailDraft(shown);
      const fileName = getInvoiceFileName(shown);
      if (!desktop) {
        // The dev web build has no desktop shell: download the PDF and open the browser's mail handler.
        downloadBlob(fileName, pdf);
        window.location.href = mailtoHref(draft);
        return;
      }
      const reply = await desktop.emailDraft({ ...draft, fileName, data: new Uint8Array(await pdf.arrayBuffer()) });
      if (!succeeded(reply)) throw new Error(desktopErrorText(reply.body));
      if (reply.body.saved) {
        toast({ title: t("The document was saved and a draft opened in your mail app.") });
      }
    });

  const handleLanguageChange = async (
    invoice: InvoiceRecord,
    language: InvoiceLanguage,
  ) => {
    if (
      (languageOverrides[invoice.publicId] ?? invoice.language) === language
    ) {
      return;
    }
    const previousLanguage =
      languageOverrides[invoice.publicId] ?? invoice.language;
    setLanguageOverrides((current) => ({
      ...current,
      [invoice.publicId]: language,
    }));
    setLanguageUpdatingId(invoice.publicId);
    try {
      const saved = await updateInvoiceLanguage(invoice.publicId, language);
      setPreviewInvoice((current) => (current?.publicId === invoice.publicId ? saved : current));
      toast({
        title: t("Invoice language updated"),
        description: t("The invoice language has been updated."),
        actions: [toastLinks.invoice(invoice.publicId)],
      });
    } catch (error) {
      setLanguageOverrides((current) => ({
        ...current,
        [invoice.publicId]: previousLanguage,
      }));
      toast({
        title: t("Couldn't update invoice language"),
        description:
          error instanceof Error
            ? error.message
            : t("Failed to update invoice language."),
        variant: "destructive",
      });
    } finally {
      setLanguageUpdatingId(null);
    }
  };

  const handleAdvanceDelivery = async (invoice: InvoiceRecord) => {
    const current = (invoice.deliveryDetails?.status ?? "issued") as DeliveryStatus;
    const next = NEXT_DELIVERY_STATUS[current];
    if (!next) return;
    try {
      await updateDeliveryStatus(invoice.publicId, next);
      toast({
        title: t("Delivery status updated"),
        description: t(DELIVERY_STATUS_LABELS[next]),
        actions: [toastLinks.invoice(invoice.publicId)],
      });
    } catch (error) {
      toast({
        title: t("Couldn't update the delivery status"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    }
  };

  const handleIssue = async (invoice: InvoiceRecord) => {
    try {
      const saved = await issueInvoice(invoice.publicId);
      toast({ title: t("Document issued"), description: invoiceDisplayNumber(saved), actions: [toastLinks.invoice(saved.publicId)] });
    } catch (error) {
      toast(issueFailureToast(t("Couldn't issue the document"), error));
    }
  };

  const handleCreditNote = async () => {
    if (!pendingCredit) return;
    setCrediting(true);
    try {
      const credit = await createCreditNote(pendingCredit.publicId);
      toast({
        title: t("Credit note issued"),
        description: credit.documentNumber ?? credit.publicId,
        actions: [toastLinks.invoice(credit.publicId)],
      });
      setPendingCredit(null);
    } catch (error) {
      toast(issueFailureToast(t("Couldn't issue the credit note"), error));
    } finally {
      setCrediting(false);
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setPendingRowIds(new Set([pendingDelete.publicId]));
    try {
      await deleteInvoice(pendingDelete.publicId);
      toast({
        title: t("Invoice removed"),
        description: t("The invoice has been removed."),
        actions: [toastLinks.history()],
      });
      if (selectedPublicId === pendingDelete.publicId) {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete("invoice");
        setSearchParams(nextParams, { replace: true });
      }
      setPendingDelete(null);
    } catch (error) {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't remove invoice"),
        description:
          error instanceof Error
            ? error.message
            : t("Failed to remove invoice."),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  /** One of a document's rarer actions, picked in its actions dialog. */
  const handleAction = (action: "print" | "email" | "delivery" | "fiscal" | "credit" | "remove", invoice: InvoiceRecord) => {
    if (action === "print" && !blockedByDiscreetMode()) setPrinting(getDisplayInvoice(invoice));
    else if (action === "email") void handleEmailDraft(invoice);
    else if (action === "delivery") void handleAdvanceDelivery(invoice);
    else if (action === "fiscal") setFiscalFor(invoice);
    else if (action === "credit") setPendingCredit(invoice);
    else setPendingDelete(invoice);
  };

  useSetPageActions(
    <Button variant="ghost" onClick={() => setAccountantOpen(true)}>
      <Upload />
      {t("Accountant export")}
    </Button>,
  );

  const invoiceColumns = useMemo<ColumnDef<InvoiceRecord>[]>(
    () => [
      {
        id: "invoice",
        accessorKey: "publicId",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Invoice")} />
        ),
        cell: ({ row }) => {
          const invoice = row.original;
          return (
            <span className="flex items-center gap-2">
              <DataTableCodeText className="text-foreground" data-row-primary>
                {invoiceDisplayNumber(invoice)}
              </DataTableCodeText>
              {/* A draft is the one status that waits on the owner. */}
              {invoice.documentNumber == null ? <Badge>{t("Draft")}</Badge> : null}
              {invoice.cancelledAt ? (
                <Badge variant="destructive">{t("Cancelled")}</Badge>
              ) : null}
              {invoice.documentKind === "delivery_note" ? (
                <Badge variant={invoice.deliveryDetails?.status === "delivered" ? "success" : "outline"}>
                  {t(
                    DELIVERY_STATUS_LABELS[
                      (invoice.deliveryDetails?.status ?? "issued") as DeliveryStatus
                    ],
                  )}
                </Badge>
              ) : null}
            </span>
          );
        },
        // The old SearchField's multi-field haystack, verbatim.
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLowerCase();
          if (!term) return true;
          const invoice = row.original;
          const haystack = [
            invoice.publicId,
            invoice.documentNumber ?? "",
            invoice.sourcePublicId,
            invoice.sourceSalePublicId,
            getDisplayInvoice(invoice).labels.title,
            invoice.customerSnapshot.name,
            invoice.issuerSnapshot.name,
            SOURCE_LABELS[invoice.sourceType],
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return haystack.includes(term);
        },
        enableHiding: false,
        meta: {
          label: t("Invoice"),
          variant: "text",
          placeholder: t("Search invoices"),
        },
      },
      {
        // What the document is, as it titles itself in its own language.
        id: "documentKind",
        accessorFn: (invoice) => invoice.documentKind,
        header: () => t("Document"),
        cell: ({ row }) => (
          <DataTablePrimaryText>{getDisplayInvoice(row.original).labels.title}</DataTablePrimaryText>
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Document kind"),
          variant: "multiSelect",
          options: Object.entries(DOCUMENT_KIND_LABELS)
            .filter(([value]) => value !== "quote")
            .map(([value, label]) => ({ value, label: t(label) })),
        },
        enableSorting: false,
      },
      {
        id: "customer",
        accessorFn: (invoice) => invoice.customerSnapshot.name || "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Customer")} />
        ),
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.customerSnapshot.name || "—"}</DataTablePrimaryText>
        ),
        meta: { label: t("Customer") },
      },
      {
        // Filter-only column (source type) — hidden via
        // initialState.columnVisibility, surfaced through the toolbar.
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
        accessorFn: (invoice) => `${invoice.sourceType} ${invoice.sourcePublicId}`,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Source")} />
        ),
        cell: ({ row }) => (
          <span className="flex items-baseline gap-1.5">
            <DataTableSecondaryText>{t(SOURCE_LABELS[row.original.sourceType])}</DataTableSecondaryText>
            <DataTableCodeText>{row.original.sourcePublicId}</DataTableCodeText>
          </span>
        ),
        meta: { label: t("Source") },
      },
      {
        id: "issueDate",
        accessorKey: "issueDate",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Issue date")} />
        ),
        cell: ({ row }) => (
          <DataTableDateText>
            {formatInvoiceDate(row.original.issueDate, getDisplayInvoice(row.original).language)}
          </DataTableDateText>
        ),
        meta: { label: t("Issue date") },
      },
      {
        // Hidden until asked for (Columns); it is changed in the document's preview.
        id: "language",
        accessorFn: (invoice) => getDisplayInvoice(invoice).language,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Language")} />
        ),
        cell: ({ getValue }) => (
          <DataTableSecondaryText>
            {DOCUMENT_LANGUAGE_OPTIONS.find((option) => option.value === getValue<string>())?.label ?? getValue<string>()}
          </DataTableSecondaryText>
        ),
        // Matches on the DISPLAYED language (override-aware), as before.
        filterFn: arrIncludesExact,
        meta: {
          label: t("Language"),
          variant: "multiSelect",
          options: DOCUMENT_LANGUAGE_OPTIONS,
        },
      },
      {
        id: "amount",
        accessorFn: (invoice) => invoice.totals.payableAmount,
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Amount")} />
          </div>
        ),
        cell: ({ row }) => {
          const invoice = row.original;
          return (
            <div className="text-right">
              <DataTableAmountText>
                {formatInvoiceMoney(
                  invoice.totals.payableAmount,
                  invoice.totals.currency,
                  getDisplayInvoice(invoice).language,
                )}
              </DataTableAmountText>
            </div>
          );
        },
        meta: { label: t("Amount") },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const invoice = row.original;
          // A draft goes to the customer once it is issued.
          const draft = invoice.documentNumber == null;
          return (
            <DataTableRowActions onClick={(event) => event.stopPropagation()}>
              <DataTableIconActionButton aria-label={t("Preview invoice")} onClick={() => handlePreview(invoice)}>
                <Eye />
              </DataTableIconActionButton>
              {/* The row's next step: a draft is issued, an issued document is saved as its PDF. */}
              {draft ? (
                <DataTableIconActionButton tone="accent" holdToConfirm holdLabel={t("Hold to issue")} onClick={() => void handleIssue(invoice)} disabled={invoice.cancelledAt != null}>
                  <Check />
                </DataTableIconActionButton>
              ) : (
                <DataTableIconActionButton aria-label={t("Save PDF")} onClick={() => void handleDownload(invoice)} disabled={downloadingId === invoice.publicId}>
                  <Download />
                </DataTableIconActionButton>
              )}
              <DataTableIconActionButton aria-label={t("More actions")} onClick={() => setActionsFor(invoice)}>
                <MoreHorizontal />
              </DataTableIconActionButton>
            </DataTableRowActions>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 116,
      },
    ],
    [downloadingId, languageOverrides],
  );

  const invoiceTable = useReactTable({
    data: invoices,
    columns: invoiceColumns,
    getRowId: (row) => row.publicId,
    initialState: {
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      columnVisibility: { sourceType: false, language: false },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });
  return (
    <>
      <ServicePageShell
        title={t("Invoicing")}
        showInitialSkeleton={isInitialLoading}
        initialSkeleton={<ServicePageInitialSkeleton metricsCount={4} />}
        showFatalError={Boolean(invoicesError) && !hasResolved}
        onRetry={() => void reloadInvoices()}
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="hero"
              title={t("Invoiced this month")}
              value={<span className="font-mono tabular-nums">{metrics.monthAmount}</span>}
              chart={metrics.monthPerDay ? <Sparkline values={metrics.monthPerDay} /> : undefined}
              icon={CalendarCheck}
              onSelect={() => invoiceTable.resetColumnFilters()}
            />
            <MetricTile
              title={t("Generated invoices")}
              periods={{
                all: {
                  value: <span className="font-mono tabular-nums">{formatNumber(invoices.length)}</span>,
                  hint: t("By month"),
                  chart: <DayBars values={metrics.byMonth.slice(-12)} />,
                },
                // Invoices issued in the period, by issue date.
                ...seriesPeriods(metrics.perDay, { format: (value) => formatNumber(value) }),
              }}
              icon={Invoice}
              onSelect={() => invoiceTable.resetColumnFilters()}
            />
            <MetricTile
              title={t("Total invoiced")}
              value={<span className="font-mono tabular-nums">{metrics.totalAmount}</span>}
              icon={Coins}
              onSelect={() => invoiceTable.resetColumnFilters()}
            />
            <MetricTile
              variant="attention"
              title={t("Drafts to issue")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.drafts.length)}</span>}
              items={metrics.drafts.map((invoice) => ({
                key: invoice.publicId,
                label: invoice.customerSnapshot.name || "—",
                detail: formatDate(invoice.issueDate, { day: "numeric", month: "short" }),
              }))}
              icon={FileText}
              onSelect={() => invoiceTable.resetColumnFilters()}
            />
          </div>
        }
      >
        {invoicesError && hasResolved ? <StaleDataNotice /> : null}
        {hasResolved && invoices.length === 0 ? (
          <DataTableZeroState
            icon={<StaticModuleIcon module="invoicing" />}
            title={t("No invoices yet")}
            description={t(
              "Send a sale, repair order, vehicle sale or rental for invoicing to generate the first invoice.",
            )}
            action={
              <Button variant="outline" onClick={() => navigate("/operations/sales")}>
                <Receipt />
                {t("Go to Sales")}
              </Button>
            }
          />
        ) : (
          <DataTable
            table={invoiceTable}
            summaryLabel={t("invoices")}
            pendingRowIds={pendingRowIds}
            onRowClick={handlePreview}
          >
            <DataTableToolbar table={invoiceTable} />
          </DataTable>
        )}
      </ServicePageShell>
      <AccountantExportDialog open={accountantOpen} onClose={() => setAccountantOpen(false)} />
      <InvoiceActionsDialog
        invoice={actionsFor}
        credited={actionsFor ? creditedPublicIds.has(actionsFor.publicId) : false}
        busy={actionsFor ? downloadingId === actionsFor.publicId : false}
        onClose={() => setActionsFor(null)}
        onAction={handleAction}
      />
      {fiscalFor ? (
        <FiscalDocumentsDialog
          open
          onClose={() => setFiscalFor(null)}
          target={{ invoiceId: fiscalFor.publicId }}
          subject={fiscalFor.documentNumber ?? fiscalFor.publicId}
        />
      ) : null}

      <Dialog
        open={Boolean(previewInvoice)}
        onOpenChange={(open) => {
          if (!open) setPreviewInvoice(null);
        }}
      >
        {previewInvoice ? (
          <FormDialogShell sensitive
            title={t("Invoice preview")}
            description={invoiceDisplayNumber(previewInvoice)}
            contentClassName="max-w-[calc(100vw-1rem)] sm:max-w-[900px]"
            bodyClassName="gap-4"
            scrollBody
            allowDismiss
          >
            <InvoicePreview
              paymentSettings={paymentSettings}
              invoice={previewInvoice}
              scale="compact"
              className="shrink-0"
            />
            <FormDialogFooter>
              {/* The document's wording follows its language: changed here, where the result shows. */}
              <div className="mr-auto w-40">
                <Select
                  value={languageOverrides[previewInvoice.publicId] ?? previewInvoice.language}
                  onValueChange={(value) => void handleLanguageChange(previewInvoice, value as InvoiceLanguage)}
                  disabled={languageUpdatingId === previewInvoice.publicId}
                >
                  <SelectTrigger aria-label={t("Invoice language")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DOCUMENT_LANGUAGE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setPreviewInvoice(null)}
              >
                <X />
                {t("Close")}
              </Button>
              <Button
                type="button"
                onClick={() => handleDownload(previewInvoice)}
                loading={downloadingId === previewInvoice.publicId}
              >
                <Download />
                {t("Save PDF")}
              </Button>
            </FormDialogFooter>
          </FormDialogShell>
        ) : null}
      </Dialog>

      <DeleteConfirmDialog
        open={Boolean(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
        title={t("Remove invoice")}
        description={t(
          "This removes the generated invoice snapshot. The source transaction stays unchanged.",
        )}
        itemName={pendingDelete?.publicId}
        onConfirm={handleDelete}
        isLoading={deleting}
      />

      {printing
        ? createPortal(
            <div className="kleaf-print-only">
              <InvoicePreview invoice={printing} paymentSettings={paymentSettings} />
            </div>,
            document.body,
          )
        : null}

      <AlertDialog
        open={Boolean(pendingCredit)}
        onOpenChange={(next) => {
          if (!next) setPendingCredit(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Issue credit note?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "A numbered credit note will be issued that fully credits this document. This is a legal document — it can be cancelled afterwards but not edited.",
              )}
              {pendingCredit ? (
                <span className="mt-2 block font-medium text-foreground">
                  {pendingCredit.documentNumber ?? pendingCredit.publicId}
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={crediting}>
              <X />
              {t("Cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              holdLabel={t("Hold to issue credit note")}
              loading={crediting}
              onClick={(event) => {
                event.preventDefault();
                void handleCreditNote();
              }}
            >
              <Receipt />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default InvoicingService;
