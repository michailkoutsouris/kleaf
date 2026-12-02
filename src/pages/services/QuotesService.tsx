import { useCallback, useEffect, useMemo, useState } from "react";

import { QUOTE_STATUS_LABELS, QUOTE_STATUS_VARIANT } from "@/components/quotes/quote-status";import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";

import { QuoteActionsDialog } from "@/components/quotes/QuoteActionsDialog";
import { QuoteDialog } from "@/components/quotes/QuoteDialog";
import { QuoteDetailDialog } from "@/components/quotes/QuoteDetailDialog";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Badge } from "@/components/ui/badge";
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
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableDateText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Breakdown, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { StaleDataNotice } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import {
  ArrowRight,
  CheckCircle2,
  MoreHorizontal,
  FileText,
  PaperPlaneRight,
  Pencil,
  Plus,
  Trash2,
} from "@/components/ui/phosphor-icons";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatDate, formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { formatMoney, formatTotalsByCurrency } from "@/shared/currency";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  convertQuoteToSale,
  deleteQuote,
  updateQuoteStatus,
  type QuoteRecord,
  type QuoteStatus,
} from "@/lib/quotes-storage";

// Lifecycle order for the Status column sort (rather than alphabetical).
const STATUS_ORDER: Record<QuoteStatus, number> = {
  draft: 0,
  sent: 1,
  accepted: 2,
  declined: 3,
};

const QuotesService = () => {
  const { currencyCode } = useOrganizationCurrency();
  const { toast } = useToast();
  const [dialog, setDialog] = useState<{ open: boolean; quote?: QuoteRecord }>({
    open: false,
  });
  const [pendingDelete, setPendingDelete] = useState<QuoteRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [actionsId, setActionsId] = useState<string | null>(null);

  useEffect(() => {
    document.title = `LM Korvin - ${t("Quotes")}`;
  }, []);

  const { data, isPending, error, refetch } = useRpcQuery<QuoteRecord[]>(
    api.quotes.listQuotes,
    {},
  );
  // The quote being deleted steps back in the table until the list is read again.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());
  const quotes = useMemo(() => data ?? [], [data]);
  const hasResolved = data !== undefined;

  // Detail dialog reads the freshest row by id, so its status badge + available
  // actions update in place after "Mark as sent" / decline without reopening.
  const detailQuote = useMemo(
    () => (detailId ? quotes.find((q) => q.id === detailId) ?? null : null),
    [detailId, quotes],
  );
  // Actions dialog reads the freshest row too, so its enabled/disabled options
  // re-evaluate in place after a lifecycle action.
  const actionsQuote = useMemo(
    () => (actionsId ? quotes.find((q) => q.id === actionsId) ?? null : null),
    [actionsId, quotes],
  );

  const money = (v: number) => formatMoney(v, currencyCode);

  const NO_CUSTOMER = "__none__";

  // Faceted filter options are derived from the loaded rows so only present
  // values show. Empty lists leave the column unfiltered (no filter button).
  const customerOptions = useMemo(() => {
    const customers = new Set<string>();
    let hasNoCustomer = false;
    for (const q of quotes) {
      if (q.customerName) customers.add(q.customerName);
      else hasNoCustomer = true;
    }
    const options = [...customers]
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ value: name, label: name }));
    if (hasNoCustomer)
      options.push({ value: NO_CUSTOMER, label: t("No customer") });
    return options;
  }, [quotes]);

  const productOptions = useMemo(() => {
    const products = new Set<string>();
    for (const q of quotes) for (const name of q.itemNames ?? []) products.add(name);
    return [...products]
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ value: name, label: name }));
  }, [quotes]);

  const metrics = useMemo(() => {
    const count = (status: QuoteStatus) => quotes.filter((q) => q.status === status).length;
    const open = quotes.filter((q) => q.status === "draft" || q.status === "sent");
    return {
      total: quotes.length,
      draft: count("draft"),
      sent: count("sent"),
      open: open.length,
      accepted: count("accepted"),
      declined: count("declined"),
      // One total per currency: quotes in different currencies are never added together.
      openValue: formatTotalsByCurrency(open.map((q) => ({ amount: q.total, currency: q.currency || currencyCode })), currencyCode),
    };
  }, [quotes, currencyCode]);

  const handleNew = useCallback(() => {
    setDialog({ open: true });
  }, []);

  useSetPageActions(
    <Button onClick={handleNew}>
      <AnimatedAddIcon />
      {t("New quote")}
    </Button>,
  );

  const STATUS_DONE_DESCRIPTION: Record<"sent" | "declined", string> = {
    sent: "The quote is marked as sent and ready to share.",
    declined: "The quote is recorded as declined.",
  };

  const runStatus = async (
    quote: QuoteRecord,
    status: "sent" | "declined",
    successKey: string,
  ) => {
    setBusyId(quote.id);
    try {
      await updateQuoteStatus(quote.id, status);
      toast({
        title: t(successKey),
        description: `${quote.id} — ${t(STATUS_DONE_DESCRIPTION[status])}`,
        actions: [toastLinks.quotes()],
      });
    } catch (error) {
      toast({
        title: t("Something went wrong"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleConvert = async (quote: QuoteRecord): Promise<boolean> => {
    setBusyId(quote.id);
    try {
      const result = await convertQuoteToSale(quote.id);
      toast({
        title: t("Quote accepted"),
        description: `${t("Sale created")}: ${result.saleId}`,
        actions: [toastLinks.sales()],
      });
      return true;
    } catch (error) {
      toast({
        title: t("Couldn't accept the quote"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setPendingRowIds(new Set([pendingDelete.id]));
    try {
      await deleteQuote(pendingDelete.id);
      toast({
        title: t("Quote deleted"),
        description: `${pendingDelete.id} — ${t("The quote and its lines were removed.")}`,
      });
      setPendingDelete(null);
    } catch (error) {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete the quote"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const quoteColumns = useMemo<ColumnDef<QuoteRecord>[]>(
    () => [
      {
        id: "id",
        accessorKey: "id",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Quote")} />
        ),
        cell: ({ row }) => (
          <DataTableCodeText className="text-foreground" data-row-primary>
            {row.original.documentNumber ?? row.original.id}
          </DataTableCodeText>
        ),
        // Toolbar search — same multi-field match the old SearchField ran.
        filterFn: (row, _columnId, value) => {
          const query = String(value ?? "").trim().toLowerCase();
          if (!query) return true;
          const quote = row.original;
          return (
            quote.id.toLowerCase().includes(query) ||
            (quote.documentNumber ?? "").toLowerCase().includes(query) ||
            (quote.customerName ?? "").toLowerCase().includes(query) ||
            (quote.itemNames ?? []).some((name) =>
              name.toLowerCase().includes(query),
            )
          );
        },
        enableHiding: false,
        meta: {
          label: t("Quote"),
          variant: "text",
          placeholder: t("Search by number, customer or product..."),
        },
      },
      {
        id: "customer",
        accessorFn: (quote) => quote.customerName ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Customer")} />
        ),
        cell: ({ row }) => (
          <DataTablePrimaryText>
            {row.original.customerName ?? t("No customer")}
          </DataTablePrimaryText>
        ),
        // Customer-less rows filter under the explicit "No customer" option;
        // the accessor stays "" so sorting keeps them first, as before.
        filterFn: (row, _columnId, value) => {
          const values = Array.isArray(value) ? (value as string[]) : [];
          if (!values.length) return true;
          return values.includes(row.original.customerName ?? NO_CUSTOMER);
        },
        meta: {
          label: t("Customer"),
          ...(customerOptions.length
            ? { variant: "multiSelect" as const, options: customerOptions }
            : {}),
        },
      },
      {
        id: "products",
        accessorFn: (quote) => (quote.itemNames ?? []).join(" "),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Products")} />
        ),
        cell: ({ row }) =>
          row.original.itemNames?.length ? (
            // One line: the names run on and are whole in the tooltip.
            <DataTableSecondaryText className="max-w-[280px] truncate" title={row.original.itemNames.join(", ")}>
              {row.original.itemNames.join(", ")}
            </DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder />
          ),
        // A row matches if ANY of its line names is selected.
        filterFn: (row, _columnId, value) => {
          const values = Array.isArray(value) ? (value as string[]) : [];
          if (!values.length) return true;
          return (row.original.itemNames ?? []).some((name) =>
            values.includes(name),
          );
        },
        meta: {
          label: t("Products"),
          ...(productOptions.length
            ? { variant: "multiSelect" as const, options: productOptions }
            : {}),
        },
      },
      {
        id: "validUntil",
        accessorFn: (quote) => quote.validUntil ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Valid until")} />
        ),
        cell: ({ row }) =>
          row.original.validUntil ? (
            <DataTableDateText>{formatDate(row.original.validUntil)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Valid until") },
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Status")} />
        ),
        cell: ({ row }) => (
          <Badge variant={QUOTE_STATUS_VARIANT[row.original.status]}>
            {t(QUOTE_STATUS_LABELS[row.original.status])}
          </Badge>
        ),
        sortingFn: (a, b) =>
          STATUS_ORDER[a.original.status] - STATUS_ORDER[b.original.status],
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: (["draft", "sent", "accepted", "declined"] as QuoteStatus[]).map(
            (status) => ({ value: status, label: t(QUOTE_STATUS_LABELS[status]) }),
          ),
        },
      },
      {
        id: "total",
        accessorKey: "total",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Total")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>{money(row.original.total)}</DataTableAmountText>
          </div>
        ),
        meta: { label: t("Total") },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const quote = row.original;
          const editable = quote.status === "draft" || quote.status === "sent";
          return (
            <DataTableRowActions
              onClick={(event) => event.stopPropagation()}
            >
              <DataTableIconActionButton
                aria-label={t("Edit quote")}
                disabled={!editable}
                onClick={() => setDialog({ open: true, quote })}
              >
                <Pencil />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                tone="danger"
                aria-label={t("Delete quote")}
                disabled={quote.status === "accepted"}
                onClick={() => setPendingDelete(quote)}
              >
                <Trash2 />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("More actions")}
                onClick={() => setActionsId(quote.id)}
              >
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
    [currencyCode, customerOptions, productOptions],
  );

  const quoteTable = useReactTable({
    data: quotes,
    columns: quoteColumns,
    getRowId: (row) => row.id,
    initialState: {
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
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
        title={t("Quotes")}
        showInitialSkeleton={isPending}
        initialSkeleton={<ServicePageInitialSkeleton metricsCount={4} />}
        showFatalError={Boolean(error) && !hasResolved}
        onRetry={() => void refetch()}
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              variant="breakdown"
              title={t("Quotes")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.total)}</span>}
              chart={
                <Breakdown
                  segments={[
                    { key: "draft", label: t("Draft"), value: metrics.draft, display: formatNumber(metrics.draft), tone: "muted" },
                    { key: "sent", label: t("Sent"), value: metrics.sent, display: formatNumber(metrics.sent), tone: "accent" },
                    { key: "accepted", label: t("Accepted"), value: metrics.accepted, display: formatNumber(metrics.accepted), tone: "success" },
                    { key: "declined", label: t("Declined"), value: metrics.declined, display: formatNumber(metrics.declined), tone: "danger" },
                  ]}
                />
              }
              icon={FileText}
              onSelect={() => quoteTable.resetColumnFilters()}
            />
            <MetricTile
              variant="progress"
              title={t("Open")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.open)}</span>}
              unit={ofTotal(formatNumber(metrics.total))}
              chart={<Meter part={metrics.open} total={metrics.total} />}
              icon={PaperPlaneRight}
              onSelect={() => quoteTable.setColumnFilters([{ id: "status", value: ["draft", "sent"] }])}
            />
            <MetricTile
              variant="progress"
              title={t("Accepted")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.accepted)}</span>}
              unit={ofTotal(formatNumber(metrics.total))}
              chart={<Meter part={metrics.accepted} total={metrics.total} tone="success" />}
              icon={CheckCircle2}
              onSelect={() => quoteTable.setColumnFilters([{ id: "status", value: ["accepted"] }])}
            />
            <MetricTile
              title={t("Open value")}
              value={<span className="font-mono tabular-nums">{metrics.openValue}</span>}
              icon={ArrowRight}
              onSelect={() => quoteTable.setColumnFilters([{ id: "status", value: ["draft", "sent"] }])}
            />
          </div>
        }
      >
        {error && hasResolved ? <StaleDataNotice /> : null}
        {hasResolved && quotes.length === 0 ? (
          <DataTableZeroState
            icon={<StaticModuleIcon module="quotes" />}
            title={t("No quotes yet")}
            description={t("Create your first quote to send a customer a price offer.")}
            action={
              <Button onClick={handleNew}>
                <Plus />
                {t("New quote")}
              </Button>
            }
          />
        ) : (
          <DataTable
            table={quoteTable}
            summaryLabel={t("quotes")}
            pendingRowIds={pendingRowIds}
            onRowClick={(quote) => setDetailId(quote.id)}
          >
            <DataTableToolbar table={quoteTable} />
          </DataTable>
        )}
      </ServicePageShell>

      <QuoteDetailDialog
        open={Boolean(detailQuote)}
        onClose={() => setDetailId(null)}
        quote={detailQuote}
        busy={busyId !== null}
        onSend={(quote) =>
          void runStatus(quote, "sent", "Quote marked as sent")
        }
        onAccept={(quote) => {
          void handleConvert(quote).then((ok) => {
            if (ok) setDetailId(null);
          });
        }}
        onDecline={(quote) =>
          void runStatus(quote, "declined", "Quote marked as declined")
        }
      />

      <QuoteActionsDialog
        open={Boolean(actionsQuote)}
        onClose={() => setActionsId(null)}
        quote={actionsQuote}
        busy={busyId !== null}
        onSend={(quote) =>
          void runStatus(quote, "sent", "Quote marked as sent")
        }
        onAccept={(quote) => {
          void handleConvert(quote).then((ok) => {
            if (ok) setActionsId(null);
          });
        }}
        onDecline={(quote) =>
          void runStatus(quote, "declined", "Quote marked as declined")
        }
      />

      <QuoteDialog
        open={dialog.open}
        onClose={() => setDialog({ open: false })}
        quote={dialog.quote}
      />

      <DeleteConfirmDialog
        open={Boolean(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
        isLoading={deleting}
        title={t("Delete quote?")}
        description={t("This permanently removes the quote and its lines.")}
        itemName={pendingDelete?.id}
      />
    </>
  );
};

export default QuotesService;
