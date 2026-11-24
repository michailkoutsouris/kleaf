import { useCallback, useEffect, useMemo, useState } from "react";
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

import OrganizationRequiredState from "@/components/OrganizationRequiredState";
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
import { Card, CardContent } from "@/components/ui/card";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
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
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { MetricTile } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { EmptyState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import {
  ArrowRight,
  CheckCircle2,
  FlowArrow,
  Eye,
  FileText,
  Link2,
  PaperPlaneRight,
  Pencil,
  Trash2,
} from "@/components/ui/phosphor-icons";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useAuth } from "@/context/AuthContext";
import { useOrgRole } from "@/hooks/useOrgRole";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { createShareLink, shareUrl } from "@/lib/share-storage";
import { formatMoney } from "@/shared/currency";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  convertQuoteToSale,
  deleteQuote,
  updateQuoteStatus,
  type QuoteRecord,
  type QuoteStatus,
} from "@/lib/quotes-storage";

const QUOTES_ACCENT = "korvin-page-accent korvin-page-accent-quotes";

const STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
};
const STATUS_VARIANT: Record<QuoteStatus, "secondary" | "outline" | "destructive"> = {
  draft: "outline",
  sent: "secondary",
  accepted: "secondary",
  declined: "destructive",
};
// Lifecycle order for the Status column sort (rather than alphabetical).
const STATUS_ORDER: Record<QuoteStatus, number> = {
  draft: 0,
  sent: 1,
  accepted: 2,
  declined: 3,
};

const QuotesService = () => {
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();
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

  const { data, isPending } = useRpcQuery<QuoteRecord[]>(
    api.quotes.listQuotes,
    {},
    { enabled: hasOrganization },
  );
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

  const metrics = useMemo(
    () => ({
      total: quotes.length,
      open: quotes.filter((q) => q.status === "draft" || q.status === "sent").length,
      accepted: quotes.filter((q) => q.status === "accepted").length,
      openValue: quotes
        .filter((q) => q.status === "draft" || q.status === "sent")
        .reduce((s, q) => s + q.total, 0),
    }),
    [quotes],
  );

  const handleNew = useCallback(() => {
    if (canEdit) setDialog({ open: true });
  }, [canEdit]);

  useSetPageActions(
    hasOrganization && canEdit ? (
      <Button onClick={handleNew}>
        <AnimatedAddIcon />
        {t("New quote")}
      </Button>
    ) : null,
  );

  const copyShareLink = async (quoteId: string) => {
    try {
      const link = await createShareLink("quote", quoteId);
      await navigator.clipboard.writeText(shareUrl(link));
      toast({ title: t("Share link copied"), description: t("The customer can accept or decline online.") });
    } catch (err) {
      toast({
        title: t("Couldn't create the share link"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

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
    try {
      await deleteQuote(pendingDelete.id);
      toast({
        title: t("Quote deleted"),
        description: `${pendingDelete.id} — ${t("The quote and its lines were removed.")}`,
      });
      setPendingDelete(null);
    } catch (error) {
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
          <>
            <DataTableCodeText className="text-foreground">
              {row.original.id}
            </DataTableCodeText>
            {row.original.acceptedSalePublicId ? (
              <DataTableSecondaryText>
                → {row.original.acceptedSalePublicId}
              </DataTableSecondaryText>
            ) : null}
          </>
        ),
        // Toolbar search — same multi-field match the old SearchField ran.
        filterFn: (row, _columnId, value) => {
          const query = String(value ?? "").trim().toLowerCase();
          if (!query) return true;
          const quote = row.original;
          return (
            quote.id.toLowerCase().includes(query) ||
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
            <div className="space-y-0.5">
              {row.original.itemNames.map((name, index) => (
                <DataTableSecondaryText key={`${name}-${index}`} title={name}>
                  {name}
                </DataTableSecondaryText>
              ))}
            </div>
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
            <DataTableSecondaryText>{row.original.validUntil}</DataTableSecondaryText>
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
          <Badge variant={STATUS_VARIANT[row.original.status]}>
            {t(STATUS_LABELS[row.original.status])}
          </Badge>
        ),
        sortingFn: (a, b) =>
          STATUS_ORDER[a.original.status] - STATUS_ORDER[b.original.status],
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: (["draft", "sent", "accepted", "declined"] as QuoteStatus[]).map(
            (status) => ({ value: status, label: t(STATUS_LABELS[status]) }),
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
            <div
              className="flex items-center justify-end gap-1"
              onClick={(event) => event.stopPropagation()}
            >
              <DataTableIconActionButton
                aria-label={t("View quote")}
                title={t("View")}
                onClick={() => setDetailId(quote.id)}
              >
                <Eye className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Copy public page link")}
                title={t("Copy public page link")}
                onClick={() => void copyShareLink(quote.id)}
              >
                <Link2 className="h-4 w-4" />
              </DataTableIconActionButton>
              {canEdit ? (
                <>
                  <DataTableIconActionButton
                    aria-label={t("Quote actions")}
                    title={t("Actions")}
                    onClick={() => setActionsId(quote.id)}
                  >
                    <FlowArrow className="h-4 w-4" />
                  </DataTableIconActionButton>
                  <DataTableIconActionButton
                    aria-label={t("Edit quote")}
                    title={t("Edit")}
                    disabled={!editable}
                    onClick={() => setDialog({ open: true, quote })}
                  >
                    <Pencil className="h-4 w-4" />
                  </DataTableIconActionButton>
                  <DataTableIconActionButton
                    tone="danger"
                    aria-label={t("Delete quote")}
                    title={t("Delete")}
                    disabled={quote.status === "accepted"}
                    onClick={() => setPendingDelete(quote)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </DataTableIconActionButton>
                </>
              ) : null}
            </div>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: canEdit ? 220 : 88,
      },
    ],
    [canEdit, copyShareLink, currencyCode, customerOptions, productOptions],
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
        backgroundClassName={QUOTES_ACCENT}
        kicker={t("Sales offers")}
        title={t("Quotes")}
        description={t(
          "Prepare price offers for customers and convert accepted ones into sales.",
        )}
        showInitialSkeleton={isPending}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
          />
        }
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState
            description={t("Create your organization first to prepare quotes.")}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile title={t("Quotes")} value={String(metrics.total)} icon={FileText} />
            <MetricTile title={t("Open")} value={String(metrics.open)} icon={PaperPlaneRight} />
            <MetricTile title={t("Accepted")} value={String(metrics.accepted)} icon={CheckCircle2} />
            <MetricTile title={t("Open value")} value={money(metrics.openValue)} icon={ArrowRight} />
          </div>
        }
      >
        <div className="space-y-4 section-change">
          <SectionHeader title={t("Quote log")} />
          {!quotes.length && hasResolved && !isPending ? (
            <Card>
              <CardContent className="py-10">
                <EmptyState
                  icon={<StaticModuleIcon module="quotes" className="h-10 w-10" />}
                  title={t("No quotes yet")}
                  description={t("Create your first quote to send a customer a price offer.")}
                  action={
                    canEdit ? (
                      <Button onClick={handleNew}>
                        <AnimatedAddIcon />
                        {t("New quote")}
                      </Button>
                    ) : null
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <DataTable
              table={quoteTable}
              summaryLabel={t("quotes")}
              onRowClick={(quote) => setDetailId(quote.id)}
            >
              <DataTableToolbar table={quoteTable} />
            </DataTable>
          )}
        </div>
      </ServicePageShell>

      <QuoteDetailDialog
        open={Boolean(detailQuote)}
        onClose={() => setDetailId(null)}
        quote={detailQuote}
        canEdit={canEdit}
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
