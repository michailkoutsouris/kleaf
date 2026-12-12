import { useTileFilters, type TileFilters } from "@/components/ui/data-table/tile-filters";
import { useCallback, useMemo, useState } from "react";

import { isQuoteOpen, QUOTE_STATUS } from "./quote-status";
import type { ColumnDef } from "@tanstack/react-table";

import { QuoteActionsMenu } from "./QuoteActionsMenu";
import { QuoteDialog } from "./QuoteDialog";
import { QuoteDetailDialog } from "./QuoteDetailDialog";
import {
  ServicePageShell,
} from "@/components/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { VocabularyBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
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
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Breakdown, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { StaleDataNotice, ZeroState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import {
  ArrowRightIcon,
  CheckCircleIcon,
  FileTextIcon,
  PaperPlaneRightIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from "@/components/ui/phosphor-icons";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { useRowDelete } from "@/hooks/use-row-delete";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatDate, formatMoney, formatNumber, formatTotalsByCurrency, useDisplayMemo } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { quoteDisplayNumber } from "./quote-document";
import { convertQuoteToSale, deleteQuote, updateQuoteStatus, type QuoteRecord } from "./quotes-storage";
import { EDITABLE_QUOTE_STATUSES, type QuoteStatus } from "@/shared/vocabularies";
import { errorToast } from "@/lib/errors";
import { useEventCallback } from "@/hooks/use-event-callback";
import { customerOrWalkIn, walkInLabel } from "@/features/customers/customer-ui";

/** The filters a metric tile opens the quotes table with (useTileFilters). */
const QUOTE_FILTERS = {
  editable: [{ id: "status", value: [...EDITABLE_QUOTE_STATUSES] }],
  accepted: [{ id: "status", value: ["accepted"] }],
} satisfies Record<string, TileFilters>;

const QuotesPage = () => {
  const { currencyCode } = useBusinessCurrency();
  const [dialog, setDialog] = useState<{ open: boolean; quote?: QuoteRecord }>({
    open: false,
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const { data, isPending, error, refetch } = useRpcQuery(
    api.quotes.listQuotes,
    {},
  );
  const quotes = useMemo(() => data ?? [], [data]);
  const remove = useRowDelete<QuoteRecord>(quotes, (quote, options) => deleteQuote(quote.id, options), {
    kind: "quote",
    rowId: (quote) => quote.id,
    name: (quote) => quote.id,
  });
  const askDelete = remove.ask;
  const hasResolved = data !== undefined;

  // Detail dialog reads the freshest row by id, so its status badge + available
  // actions update in place after "Mark as sent" / decline without reopening.
  const detailQuote = useMemo(
    () => (detailId ? quotes.find((q) => q.id === detailId) ?? null : null),
    [detailId, quotes],
  );

  /** A quote's total in the currency it was made in. */
  const quoteTotal = useCallback((quote: QuoteRecord) => ({ amount: quote.total, currency: quote.currency || currencyCode }), [currencyCode]);

  // Faceted filter options are derived from the loaded rows so only present
  // values show. Empty lists leave the column unfiltered (no filter button).
  const customerOptions = useDisplayMemo(() => {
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
    if (hasNoCustomer) options.push({ value: "", label: walkInLabel() });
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
      openValue: formatTotalsByCurrency(open.map(quoteTotal), currencyCode),
    };
  }, [quotes, currencyCode, quoteTotal]);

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

  const runStatus = useEventCallback(async (
    quote: QuoteRecord,
    status: "sent" | "declined",
    successKey: string,
  ) => {
    setBusyId(quote.id);
    try {
      await updateQuoteStatus(quote.id, quote.version, status);
      toast({
        title: t(successKey),
        description: `${quote.id} — ${t(STATUS_DONE_DESCRIPTION[status])}`,
        actions: [toastLinks.quotes()],
      });
    } catch (error) {
      errorToast(t("Something went wrong"), error);
    } finally {
      setBusyId(null);
    }
  });

  const handleConvert = async (quote: QuoteRecord): Promise<boolean> => {
    setBusyId(quote.id);
    try {
      const result = await convertQuoteToSale(quote.id, quote.version);
      toast({
        title: t("Quote accepted"),
        description: labelValue(t("Sale created"), result.saleId),
        actions: [toastLinks.sales()],
      });
      return true;
    } catch (error) {
      errorToast(t("Couldn't accept the quote"), error);
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const quoteColumns = useDisplayMemo<ColumnDef<QuoteRecord>[]>(
    () => [
      {
        id: "id",
        accessorKey: "id",
        cell: ({ row }) => (
          <DataTableCodeText className="text-foreground">
            {quoteDisplayNumber(row.original)}
          </DataTableCodeText>
        ),
        enableHiding: false,
        meta: {
          label: t("Quote"),
          variant: "text",
          search: (quote) => [quote.id, quote.documentNumber, quote.customerName, ...(quote.itemNames ?? [])],
          placeholder: t("Search by number, customer or product…"),
        },
      },
      {
        id: "customer",
        accessorFn: (quote) => quote.customerName ?? "",
        cell: ({ row }) => (
          <DataTablePrimaryText>
            {customerOrWalkIn(row.original.customerName)}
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
          <VocabularyBadge vocabulary={QUOTE_STATUS} value={row.original.status} />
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
          <DataTableAmountText>{formatMoney(row.original.total, quoteTotal(row.original).currency)}</DataTableAmountText>
        ),
        meta: { label: t("Total"), align: "right" },
      },
      rowActionsColumn<QuoteRecord>(
        (quote) => (
          <>
            <IconActionButton
              aria-label={t("Edit quote")}
              disabled={!isQuoteOpen(quote.status)}
              onClick={() => setDialog({ open: true, quote })}
            >
              <PencilIcon />
            </IconActionButton>
            <IconActionButton
              tone="danger"
              aria-label={t("Delete quote")}
              disabled={quote.status === "accepted"}
              onClick={() => askDelete(quote)}
            >
              <TrashIcon />
            </IconActionButton>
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
    [customerOptions, productOptions, busyId, quoteTotal, runStatus, askDelete],
  );

  const quoteTable = useDataTable({
    data: quotes,
    columns: quoteColumns,
    getRowId: (row) => row.id,
  });
  const tiles = useTileFilters();

  return (
    <>
      <ServicePageShell
        module="quotes"
        state={isPending ? "loading" : Boolean(error) && !hasResolved ? "error" : "ready"}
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
                    tone: tone ?? "neutral",
                  }))}
                />
              }
              icon={FileTextIcon}
              onSelect={() => tiles.show()}
            />
            <MetricTile
              variant="progress"
              title={t("Open")}
              value={formatNumber(metrics.open)}
              unit={ofTotal(formatNumber(metrics.total))}
              chart={<Meter part={metrics.open} total={metrics.total} />}
              icon={PaperPlaneRightIcon}
              onSelect={() => tiles.show(QUOTE_FILTERS.editable)}
            />
            <MetricTile
              variant="progress"
              title={t("Accepted")}
              value={formatNumber(metrics.accepted)}
              unit={ofTotal(formatNumber(metrics.total))}
              chart={<Meter part={metrics.accepted} total={metrics.total} tone="success" />}
              icon={CheckCircleIcon}
              onSelect={() => tiles.show(QUOTE_FILTERS.accepted)}
            />
            <MetricTile
              title={t("Open value")}
              value={metrics.openValue}
              icon={ArrowRightIcon}
              onSelect={() => tiles.show(QUOTE_FILTERS.editable)}
            />
          </div>
        }
      >
        {error && hasResolved ? <StaleDataNotice /> : null}
        {hasResolved && quotes.length === 0 ? (
          <ZeroState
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
            filterRequest={tiles.requested()}
            pendingRowIds={remove.pendingRowIds}
            onRowClick={(quote) => setDetailId(quote.id)}
          >
            <DataTableToolbar table={quoteTable} exportName="quotes" />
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
      />
    </>
  );
};

export default QuotesPage;
