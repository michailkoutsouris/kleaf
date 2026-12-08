import { useCallback, useEffect, useMemo, useState } from "react";

import { isQuoteOpen, OPEN_QUOTE_STATUSES, QUOTE_STATUS } from "@/components/quotes/quote-status";
import type { ColumnDef } from "@tanstack/react-table";

import { QuoteActionsMenu } from "@/components/quotes/QuoteActionsMenu";
import { QuoteDialog } from "@/components/quotes/QuoteDialog";
import { QuoteDetailDialog } from "@/components/quotes/QuoteDetailDialog";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTableIconActionButton, rowActionsColumn } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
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
import { ArrowRightIcon, CheckCircleIcon, FileTextIcon, PaperPlaneRightIcon, PencilIcon, PlusIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useRowDelete } from "@/hooks/use-row-delete";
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

const QuotesService = () => {
  const { currencyCode } = useOrganizationCurrency();
  const { toast } = useToast();
  const [dialog, setDialog] = useState<{ open: boolean; quote?: QuoteRecord }>({
    open: false,
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  useEffect(() => {
    document.title = `kleaf - ${t("Quotes")}`;
  }, []);

  const { data, isPending, error, refetch } = useRpcQuery<QuoteRecord[]>(
    api.quotes.listQuotes,
    {},
  );
  const quotes = useMemo(() => data ?? [], [data]);
  const remove = useRowDelete<QuoteRecord>(quotes, (quote) => deleteQuote(quote.id), {
    rowId: (quote) => quote.id,
    name: (quote) => quote.id,
  });
  const hasResolved = data !== undefined;

  // Detail dialog reads the freshest row by id, so its status badge + available
  // actions update in place after "Mark as sent" / decline without reopening.
  const detailQuote = useMemo(
    () => (detailId ? quotes.find((q) => q.id === detailId) ?? null : null),
    [detailId, quotes],
  );
  // Actions dialog reads the freshest row too, so its enabled/disabled options
  // re-evaluate in place after a lifecycle action.

  const money = (v: number) => formatMoney(v, currencyCode);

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
    // "" is a customer-less quote's value, as the column's accessor gives it.
    if (hasNoCustomer) options.push({ value: "", label: t("No customer") });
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
    const open = quotes.filter((q) => isQuoteOpen(q.status));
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

  const quoteColumns = useMemo<ColumnDef<QuoteRecord>[]>(
    () => [
      {
        id: "id",
        accessorKey: "id",
        cell: ({ row }) => (
          <DataTableCodeText className="text-foreground">
            {row.original.documentNumber ?? row.original.id}
          </DataTableCodeText>
        ),
        enableHiding: false,
        meta: {
          label: t("Quote"),
          variant: "text",
          search: (quote) => [quote.id, quote.documentNumber, quote.customerName, ...(quote.itemNames ?? [])],
          placeholder: t("Search by number, customer or product..."),
        },
      },
      {
        id: "customer",
        accessorFn: (quote) => quote.customerName ?? "",
        cell: ({ row }) => (
          <DataTablePrimaryText>
            {row.original.customerName ?? t("No customer")}
          </DataTablePrimaryText>
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Customer"),
          ...(customerOptions.length
            ? { variant: "multiSelect" as const, options: customerOptions }
            : {}),
        },
      },
      {
        id: "products",
        accessorFn: (quote) => (quote.itemNames ?? []).join(", "),
        cell: ({ getValue }) =>
          getValue<string>() ? (
            <DataTableSecondaryText>{getValue<string>()}</DataTableSecondaryText>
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
          truncate: true,
          ...(productOptions.length
            ? { variant: "multiSelect" as const, options: productOptions }
            : {}),
        },
      },
      {
        id: "validUntil",
        accessorFn: (quote) => quote.validUntil ?? "",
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
        cell: ({ row }) => (
          <Badge tone={QUOTE_STATUS.tone(row.original.status)}>
            {QUOTE_STATUS.label(row.original.status)}
          </Badge>
        ),
        sortingFn: (a, b) =>
          QUOTE_STATUS.values.indexOf(a.original.status) - QUOTE_STATUS.values.indexOf(b.original.status),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: QUOTE_STATUS.options(),
        },
      },
      {
        id: "total",
        accessorKey: "total",
        cell: ({ row }) => (
          <DataTableAmountText>{money(row.original.total)}</DataTableAmountText>
        ),
        meta: { label: t("Total"), align: "right" },
      },
      rowActionsColumn<QuoteRecord>(
        (quote) => (
          <>
            <DataTableIconActionButton
              aria-label={t("Edit quote")}
              disabled={!isQuoteOpen(quote.status)}
              onClick={() => setDialog({ open: true, quote })}
            >
              <PencilIcon />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              tone="danger"
              aria-label={t("Delete quote")}
              disabled={quote.status === "accepted"}
              onClick={() => remove.ask(quote)}
            >
              <TrashIcon />
            </DataTableIconActionButton>
            {/* The handlers read only setters and toast, so a cell built earlier still acts right. */}
            <QuoteActionsMenu
              quote={quote}
              busy={busyId !== null}
              onSend={(target) => void runStatus(target, "sent", "Quote marked as sent")}
              onAccept={(target) => void handleConvert(target)}
              onDecline={(target) => void runStatus(target, "declined", "Quote marked as declined")}
            />
          </>
        ),
        { buttons: 3 },
      ),
    ],
    [currencyCode, customerOptions, productOptions, busyId, remove.ask],
  );

  const quoteTable = useDataTable({
    data: quotes,
    columns: quoteColumns,
    getRowId: (row) => row.id,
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
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="breakdown"
              title={t("Quotes")}
              value={formatNumber(metrics.total)}
              chart={
                <Breakdown
                  segments={QUOTE_STATUS.options().map(({ value, label, tone }) => ({
                    key: value,
                    label,
                    value: metrics[value],
                    display: formatNumber(metrics[value]),
                    tone,
                  }))}
                />
              }
              icon={FileTextIcon}
              onSelect={() => quoteTable.resetColumnFilters()}
            />
            <MetricTile
              variant="progress"
              title={t("Open")}
              value={formatNumber(metrics.open)}
              unit={ofTotal(formatNumber(metrics.total))}
              chart={<Meter part={metrics.open} total={metrics.total} />}
              icon={PaperPlaneRightIcon}
              onSelect={() => quoteTable.setColumnFilters([{ id: "status", value: OPEN_QUOTE_STATUSES }])}
            />
            <MetricTile
              variant="progress"
              title={t("Accepted")}
              value={formatNumber(metrics.accepted)}
              unit={ofTotal(formatNumber(metrics.total))}
              chart={<Meter part={metrics.accepted} total={metrics.total} tone="success" />}
              icon={CheckCircleIcon}
              onSelect={() => quoteTable.setColumnFilters([{ id: "status", value: ["accepted"] }])}
            />
            <MetricTile
              title={t("Open value")}
              value={metrics.openValue}
              icon={ArrowRightIcon}
              onSelect={() => quoteTable.setColumnFilters([{ id: "status", value: OPEN_QUOTE_STATUSES }])}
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
                <PlusIcon />
                {t("New quote")}
              </Button>
            }
          />
        ) : (
          <DataTable
            table={quoteTable}
            summaryLabel={t("quotes")}
            pendingRowIds={remove.pendingRowIds}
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

      <QuoteDialog
        open={dialog.open}
        onClose={() => setDialog({ open: false })}
        quote={dialog.quote}
      />

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t("Delete quote?")}
        description={t("This permanently removes the quote and its lines.")}
      />
    </>
  );
};

export default QuotesService;
