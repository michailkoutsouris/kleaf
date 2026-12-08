import { useMemo, useState, type ReactNode } from "react";
import {
  getCoreRowModel,
  getFacetedMinMaxValues,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
} from "@tanstack/react-table";
import {
  TableCell,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { PencilIcon, TrashIcon, CheckIcon, EyeIcon, XIcon } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { formatISO, subDays, subMonths } from "date-fns";
import { cn } from "@/lib/utils";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import RegisterClosureWarningDialog from "./RegisterClosureWarningDialog";
import { deleteRegisterClosure, saveRegisterClosure } from "@/lib/storage";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import {
  DataTableActionsCell,
  DataTableIconActionButton,
  DataTableRowActions,
} from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import {
  DataTableDisplayPanel,
  DataTableToolbar,
} from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import {
  DataTableAmountText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import type { RegisterClosureRecord } from "./RegisterClosureDialog";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

/* ── Types ─────────────────────────────────────────────────────────── */

export interface ClosureSuggestion {
  date: string;
  cashSales: number;
  cardSales: number;
  totalSales: number;
}

interface RegisterClosuresTableProps {
  closures: RegisterClosureRecord[];
  suggestions: ClosureSuggestion[];
  baseRegisterAmount: number;
  /** LOC- publicId → display name, for each closure's Location column. */
  locationNames?: Record<string, string>;
  onEdit: (closure: RegisterClosureRecord) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

/* ── Helpers ───────────────────────────────────────────────────────── */


const roundAmount = (value: number) => Math.round(value * 100) / 100;

const getExpectedCardBankSales = (
  totalSales: number,
  expectedCashSales: number,
) => roundAmount(totalSales - expectedCashSales);

const parseDateString = (dateStr: string): string | null => {
  if (!dateStr?.trim()) return null;
  const match = dateStr.match(/(\d{4})-(\d{2})-(\d{2})/);
  return match ? match[0] : null;
};

const formatDateDisplay = (dateString: string) => {
  const parsedDate = parseDateString(dateString);
  if (!parsedDate) return dateString;

  return formatDate(new Date(`${parsedDate}T00:00:00`));
};

function getTimeSpanCutoff(span: string): string | null {
  const now = new Date();
  switch (span) {
    case "7d":
      return formatISO(subDays(now, 7), { representation: "date" });
    case "30d":
      return formatISO(subDays(now, 30), { representation: "date" });
    case "3m":
      return formatISO(subMonths(now, 3), { representation: "date" });
    case "6m":
      return formatISO(subMonths(now, 6), { representation: "date" });
    case "1y":
      return formatISO(subMonths(now, 12), { representation: "date" });
    default:
      return null;
  }
}

/* ── Main table ────────────────────────────────────────────────────── */

const RegisterClosuresTable = ({
  closures,
  suggestions,
  baseRegisterAmount,
  locationNames,
  onEdit,
  filterRequest,
}: RegisterClosuresTableProps) => {
  const { toast } = useToast();
  const { formatAmount, currencyCode } = useOrganizationCurrency();
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<string>>(
    new Set(),
  );
  const [acceptingDate, setAcceptingDate] = useState<string | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    closure: RegisterClosureRecord | null;
  }>({ open: false, closure: null });
  const [isDeleting, setIsDeleting] = useState(false);
  // The closure being deleted steps back in the table until the list is read again.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());
  const [warningDialog, setWarningDialog] = useState<{
    open: boolean;
    closure: RegisterClosureRecord | null;
  }>({ open: false, closure: null });

  // ── Period filter options (faceted column filter) ─────────────────
  const periodFilterOptions = useMemo(
    () => [
      { value: "7d", label: t("Last 7 days") },
      { value: "30d", label: t("Last 30 days") },
      { value: "3m", label: t("Last 3 months") },
      { value: "6m", label: t("Last 6 months") },
      { value: "1y", label: t("Last year") },
    ],
    [],
  );

  // ── Suggestion toggle (Display dropdown) ─────────────────────────
  const suggestionToggle = (
    <label className="flex items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-medium text-foreground">
          {t("Show suggestions")}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("Show days with sales but no register closure record.")}
        </p>
      </div>
      <Switch
        checked={showSuggestions}
        onCheckedChange={setShowSuggestions}
        aria-label={t("Show suggestions")}
      />
    </label>
  );

  // Search, period AND the amount ranges are all toolbar column filters now
  // (the amount columns use the kit's `range` variant); nothing pre-filters
  // the data outside TanStack.

  // ── Visible suggestions ──────────────────────────────────────────
  const visibleSuggestions = useMemo(() => {
    if (!showSuggestions) return [];
    return suggestions.filter((s) => !dismissedSuggestions.has(s.date));
  }, [suggestions, showSuggestions, dismissedSuggestions]);

  // ── Handlers ─────────────────────────────────────────────────────
  const handleDelete = (closure: RegisterClosureRecord) => {
    setDeleteDialog({ open: true, closure });
  };

  const confirmDelete = async () => {
    if (!deleteDialog.closure) return;

    setIsDeleting(true);
    setPendingRowIds(new Set([String(deleteDialog.closure.id)]));
    try {
      await deleteRegisterClosure(deleteDialog.closure.id);
      toast({
        title: t("Register closure deleted"),
        description: t("Register closure deleted successfully."),
        actions: [toastLinks.history()],
      });
    } catch {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to delete register closure."),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
      setDeleteDialog({ open: false, closure: null });
    }
  };

  // A closure that is off opens its warnings first (they lead on to editing); any other opens its edit.
  const handleRowClick = (closure: RegisterClosureRecord) => {
    if (closure.warnings.length > 0) setWarningDialog({ open: true, closure });
    else onEdit(closure);
  };

  const handleAcceptSuggestion = async (suggestion: ClosureSuggestion) => {
    setAcceptingDate(suggestion.date);
    try {
      const closingCash =
        Math.round((baseRegisterAmount + suggestion.cashSales) * 100) / 100;
      await saveRegisterClosure({
        date: suggestion.date,
        openingCash: baseRegisterAmount,
        cashSales: suggestion.cashSales,
        cardSales: suggestion.cardSales,
        totalSales: suggestion.totalSales,
        closingCash,
      });
      toast({
        title: t("Register closure created"),
        description: t("Register closure created from sales data."),
        actions: [toastLinks.registerClosures()],
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : t("Failed to create register closure.");
      toast({
        title: t("Couldn't save"),
        description: message,
        variant: "destructive",
      });
    } finally {
      setAcceptingDate(null);
    }
  };

  const handleDismissSuggestion = (date: string) => {
    setDismissedSuggestions((prev) => new Set(prev).add(date));
  };

  const columns = useMemo<ColumnDef<RegisterClosureRecord>[]>(() => {
    const mismatched = (closure: RegisterClosureRecord, type: string) =>
      closure.warnings.some((warning) => warning.type === type);
    const expectedCard = (closure: RegisterClosureRecord) =>
      closure.expectedCardSales ?? getExpectedCardBankSales(closure.expectedTotalSales, closure.expectedCashSales);

    /**
     * A declared amount, one line. Off what the sales recorded, it takes the
     * warning colour and names the expected figure in its tooltip; the figures
     * side by side are a click away (the row, or the Expected columns).
     */
    const declared = (
      id: string,
      label: string,
      amount: (closure: RegisterClosureRecord) => number,
      expected: (closure: RegisterClosureRecord) => number,
      mismatch?: string,
    ): ColumnDef<RegisterClosureRecord> => ({
      id,
      accessorFn: amount,
      header: ({ column }) => (
        <div className="flex justify-end">
          <DataTableColumnHeader column={column} label={label} />
        </div>
      ),
      cell: ({ row }) => {
        const off = mismatch ? mismatched(row.original, mismatch) : false;
        return (
          <div className="text-right">
            <DataTableAmountText
              className={off ? "text-[hsl(var(--warning-foreground))]" : undefined}
              title={off ? `${t("Expected")} ${formatAmount(expected(row.original))}` : undefined}
            >
              {formatAmount(amount(row.original))}
            </DataTableAmountText>
          </div>
        );
      },
      filterFn: "inNumberRange",
      meta: { label, variant: "range", rangeFormatter: formatAmount },
    });

    /** What the recorded sales (or the float) say, hidden until asked for under Columns. */
    const counterpart = (
      id: string,
      label: string,
      amount: (closure: RegisterClosureRecord) => number,
    ): ColumnDef<RegisterClosureRecord> => ({
      id,
      accessorFn: amount,
      header: ({ column }) => (
        <div className="flex justify-end">
          <DataTableColumnHeader column={column} label={label} />
        </div>
      ),
      cell: ({ row }) => (
        <div className="text-right">
          <DataTableSecondaryText className="font-mono tabular-nums">{formatAmount(amount(row.original))}</DataTableSecondaryText>
        </div>
      ),
      meta: { label },
    });

    const defs: ColumnDef<RegisterClosureRecord>[] = [
      {
        id: "date",
        accessorKey: "date",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Date")} />
        ),
        cell: ({ row }) => <DataTableDateText>{formatDateDisplay(row.original.date)}</DataTableDateText>,
        // Toolbar search: date (raw + displayed), location and notes.
        filterFn: (row, _columnId, value) => {
          const query = String(value ?? "").toLowerCase();
          if (!query) return true;
          const closure = row.original;
          const locationName = closure.locationId
            ? locationNames?.[closure.locationId]
            : undefined;
          return Boolean(
            closure.date.includes(query) ||
              formatDateDisplay(closure.date).toLowerCase().includes(query) ||
              locationName?.toLowerCase().includes(query) ||
              closure.notes?.toLowerCase().includes(query),
          );
        },
        enableHiding: false,
        meta: {
          label: t("Date"),
          variant: "text",
          placeholder: t("Search by date or notes..."),
        },
      },
      {
        // One closure per location per day: the location is part of the row's identity.
        id: "location",
        accessorFn: (closure) => (closure.locationId ? (locationNames?.[closure.locationId] ?? "") : ""),
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Location")} />,
        cell: ({ getValue }) =>
          getValue<string>() ? <DataTableSecondaryText>{getValue<string>()}</DataTableSecondaryText> : <DataTablePlaceholder />,
        meta: { label: t("Location") },
      },
      {
        // Filter-only column: the date-bucket period filter.
        id: "period",
        accessorFn: (closure) => closure.date,
        filterFn: (row, columnId, value) => {
          const selected = Array.isArray(value) ? (value as string[]) : [];
          if (selected.length === 0) return true;
          const cutoff = getTimeSpanCutoff(selected[0]);
          if (!cutoff) return true;
          return row.getValue<string>(columnId) >= cutoff;
        },
        enableSorting: false,
        enableHiding: false,
        meta: {
          label: t("Period"),
          variant: "select",
          options: periodFilterOptions,
        },
      },
      declared("totalSales", t("Total (Z)"), (c) => c.totalSales, (c) => c.expectedTotalSales, "sales_total_mismatch"),
      counterpart("expectedTotalSales", t("Expected Total Sales"), (c) => c.expectedTotalSales),
      declared("cardSales", t("Card/Bank"), (c) => c.cardSales, expectedCard, "card_sales_mismatch"),
      counterpart("expectedCardSales", t("Expected Card/Bank Sales"), expectedCard),
      declared("cashSales", t("Cash"), (c) => c.cashSales, (c) => c.expectedCashSales),
      counterpart("expectedCashSales", t("Expected Cash Sales"), (c) => c.expectedCashSales),
      counterpart("openingCash", t("Opening Cash"), (c) => Number(c.openingCash || 0)),
      {
        // The drawer itself: the closing cash that is reconciled.
        ...declared(
          "register",
          t("Register"),
          (c) => Number(c.closingCash || 0),
          (c) => roundAmount(Number(c.openingCash || 0) + c.cashSales),
          "cash_total_mismatch",
        ),
        filterFn: undefined,
        meta: { label: t("Register") },
      },
      {
        id: "reconciliation",
        accessorFn: (closure) => closure.warnings.length,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Reconciliation")} />
        ),
        cell: ({ row }) =>
          row.original.warnings.length ? (
            <Badge variant="warning">
              {row.original.warnings.length}{" "}
              {row.original.warnings.length === 1
                ? t("warning")
                : t("Warnings").toLowerCase()}
            </Badge>
          ) : (
            // The rule, so it stays quiet: only a day that is off takes a colour.
            <Badge variant="outline" icon={CheckIcon}>{t("Reconciled")}</Badge>
          ),
        meta: { label: t("Reconciliation") },
      },
    ];

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => (
        <DataTableRowActions
          onClick={(event) => event.stopPropagation()}
        >
          <DataTableIconActionButton
            aria-label={t("Edit Closure")}
            onClick={() => onEdit(row.original)}
          >
            <PencilIcon />
          </DataTableIconActionButton>
          <DataTableIconActionButton
            tone="danger"
            aria-label={t("Delete")}
            onClick={() => handleDelete(row.original)}
          >
            <TrashIcon />
          </DataTableIconActionButton>
        </DataTableRowActions>
      ),
      enableSorting: false,
      enableHiding: false,
      size: 88,
    });
    return defs;
  }, [locationNames, onEdit, periodFilterOptions, currencyCode]);

  const table = useReactTable({
    data: closures,
    columns,
    getRowId: (row) => String(row.id),
    initialState: {
      sorting: [{ id: "date", desc: true }],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Filter-only column — never rendered as a table column.
      columnVisibility: {
        period: false,
        // What the sales and the float say is a click away, under Columns.
        expectedTotalSales: false,
        expectedCardSales: false,
        expectedCashSales: false,
        openingCash: false,
      },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getFacetedMinMaxValues: getFacetedMinMaxValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  // Controls that aren't column metadata (suggestion visibility) sit behind
  // a Display trigger matching the Columns button. The amount ranges moved to
  // the toolbar as `range`-variant column filters.
  const displayDropdown = (
    <DataTableDisplayPanel icon={EyeIcon}
      className="w-80">
      <div className="space-y-3">
        {suggestionToggle}
      </div>
    </DataTableDisplayPanel>
  );

  // A suggestion's row follows the columns that are showing, so it stays in
  // line whatever the person hides or shows under Columns.
  const suggestionRows = visibleSuggestions.map((suggestion) => {
    const isAccepting = acceptingDate === suggestion.date;
    const expectedCardBankSales = getExpectedCardBankSales(suggestion.totalSales, suggestion.cashSales);
    const amounts: Record<string, number> = {
      totalSales: suggestion.totalSales,
      expectedTotalSales: suggestion.totalSales,
      cardSales: suggestion.cardSales,
      expectedCardSales: expectedCardBankSales,
      cashSales: suggestion.cashSales,
      expectedCashSales: suggestion.cashSales,
      openingCash: baseRegisterAmount,
      register: roundAmount(baseRegisterAmount + suggestion.cashSales),
    };
    const cell = (columnId: string): ReactNode => {
      if (columnId === "date") {
        return <DataTableDateText className="text-muted-foreground">{formatDateDisplay(suggestion.date)}</DataTableDateText>;
      }
      if (columnId === "reconciliation") return <Badge variant="secondary">{t("Suggested")}</Badge>;
      if (columnId in amounts) {
        return (
          <div className="text-right">
            <DataTableAmountText className="text-muted-foreground">{formatAmount(amounts[columnId])}</DataTableAmountText>
          </div>
        );
      }
      return <DataTablePlaceholder />;
    };

    return (
      <TableRow
        key={`suggestion-${suggestion.date}`}
        // kleaf-dt-row-muted keeps the sticky actions cell matching the
        // muted tint (see index.css) instead of a white gap.
        className="kleaf-dt-row-muted bg-fill-sunken text-muted-foreground"
      >
        {table.getVisibleLeafColumns().map((column) =>
          column.id === "actions" ? (
            <DataTableActionsCell key={column.id}>
              <DataTableIconActionButton
                aria-label={t("Accept suggestion")}
                onClick={() => void handleAcceptSuggestion(suggestion)}
                disabled={isAccepting}
              >
                <CheckIcon />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Dismiss suggestion")}
                onClick={() => handleDismissSuggestion(suggestion.date)}
                disabled={isAccepting}
              >
                <XIcon />
              </DataTableIconActionButton>
            </DataTableActionsCell>
          ) : (
            <TableCell key={column.id}>{cell(column.id)}</TableCell>
          ),
        )}
      </TableRow>
    );
  });

  if (closures.length === 0 && visibleSuggestions.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="register-closure" />}
        title={t("No register closures yet")}
        description={t(
          "Add your first register closure to start tracking daily reconciliation.",
        )}
      />
    );
  }

  return (
    <>
      <DataTable
        table={table}
        filterRequest={filterRequest}
        summaryLabel={t("register closures")}
        beforeRows={suggestionRows}
        emptyContent={visibleSuggestions.length > 0 ? null : undefined}
        pendingRowIds={pendingRowIds}
        onRowClick={handleRowClick}
        rowClassName={(closure) =>
          cn(
            // kleaf-dt-row-attention mirrors this warning hover onto the
            // pinned actions cell (see index.css).
            closure.warnings.length > 0 && "kleaf-dt-row-attention hover:bg-warning/5",
          )
        }
      >
        <DataTableToolbar table={table}>{displayDropdown}</DataTableToolbar>
      </DataTable>

      <DeleteConfirmDialog
        open={deleteDialog.open}
        onCancel={() => setDeleteDialog({ open: false, closure: null })}
        onConfirm={confirmDelete}
        isLoading={isDeleting}
        title={t("Delete register closure?")}
        description={t(
          "This action cannot be undone. The register closure record will be permanently deleted.",
        )}
        itemName={
          deleteDialog.closure
            ? `${formatDateDisplay(deleteDialog.closure.date)} — ${formatAmount(deleteDialog.closure.totalSales)}`
            : undefined
        }
      />

      <RegisterClosureWarningDialog
        open={warningDialog.open}
        onClose={() => setWarningDialog({ open: false, closure: null })}
        closure={warningDialog.closure}
        onEdit={onEdit}
      />
    </>
  );
};

export default RegisterClosuresTable;
