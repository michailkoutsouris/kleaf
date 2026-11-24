import { useMemo, useState } from "react";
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
} from "@tanstack/react-table";
import {
  TableCell,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Pencil, Trash2, Check, Eye, X } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { t, getLanguage } from "@/lib/i18n";
import { format, subDays, subMonths } from "date-fns";
import { cn } from "@/lib/utils";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import RegisterClosureWarningDialog from "./RegisterClosureWarningDialog";
import { deleteRegisterClosure, saveRegisterClosure } from "@/lib/storage";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import {
  DataTableActionsCell,
  DataTableIconActionButton,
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
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import type { RegisterClosureRecord } from "./RegisterClosureDialog";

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
  /** LOC- publicId → display name, for the location line under each date. */
  locationNames?: Record<string, string>;
  onEdit: (closure: RegisterClosureRecord) => void;
  canManage?: boolean;
}

/* ── Helpers ───────────────────────────────────────────────────────── */

const formatAmount = (value: number) =>
  `€${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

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

  const locale = getLanguage() === "en" ? "en-GB" : "el-GR";
  return new Date(`${parsedDate}T00:00:00`).toLocaleDateString(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

function getTimeSpanCutoff(span: string): string | null {
  const now = new Date();
  switch (span) {
    case "7d":
      return format(subDays(now, 7), "yyyy-MM-dd");
    case "30d":
      return format(subDays(now, 30), "yyyy-MM-dd");
    case "3m":
      return format(subMonths(now, 3), "yyyy-MM-dd");
    case "6m":
      return format(subMonths(now, 6), "yyyy-MM-dd");
    case "1y":
      return format(subMonths(now, 12), "yyyy-MM-dd");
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
  canManage = true,
}: RegisterClosuresTableProps) => {
  const { toast } = useToast();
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
    <label className="flex items-start justify-between gap-3 rounded-md border border-border/60 bg-secondary/20 px-3 py-3">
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
    if (!showSuggestions || !canManage) return [];
    return suggestions.filter((s) => !dismissedSuggestions.has(s.date));
  }, [suggestions, showSuggestions, canManage, dismissedSuggestions]);

  // ── Handlers ─────────────────────────────────────────────────────
  const handleDelete = (closure: RegisterClosureRecord) => {
    setDeleteDialog({ open: true, closure });
  };

  const confirmDelete = async () => {
    if (!deleteDialog.closure) return;

    setIsDeleting(true);
    try {
      await deleteRegisterClosure(deleteDialog.closure.id);
      toast({
        title: t("Register closure deleted"),
        description: t("Register closure deleted successfully."),
      });
    } catch {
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

  const handleRowClick = (closure: RegisterClosureRecord) => {
    if (closure.warnings.length > 0) {
      setWarningDialog({ open: true, closure });
    }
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
    const defs: ColumnDef<RegisterClosureRecord>[] = [
      {
        id: "date",
        accessorKey: "date",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Date")} />
        ),
        cell: ({ row }) => {
          const locationName = row.original.locationId
            ? locationNames?.[row.original.locationId]
            : undefined;
          return (
            <div className="space-y-0.5">
              <DataTableDateText className="block">
                {formatDateDisplay(row.original.date)}
              </DataTableDateText>
              {locationName ? (
                <DataTableSecondaryText className="block">
                  {locationName}
                </DataTableSecondaryText>
              ) : null}
            </div>
          );
        },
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
        meta: {
          label: t("Date"),
          variant: "text",
          placeholder: t("Search by date or notes..."),
        },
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
      // Each metric is ONE column: the declared amount on top and its labeled
      // counterpart (expected / opening) as a second line. The old layout gave
      // every declared/expected value its own column, and the long nowrap
      // headers ("Expected Card/Bank Sales") — not the numbers — forced the
      // huge row width. Nothing is dropped: every value stays visible, and a
      // mismatch tints the expected line via the warning colour.
      {
        id: "totalSales",
        accessorKey: "totalSales",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Total (Z)")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5 text-right">
            <DataTableAmountText className="block text-primary">
              {formatAmount(row.original.totalSales)}
            </DataTableAmountText>
            <DataTableSecondaryText
              className={cn(
                "block tabular-nums",
                row.original.warnings.some(
                  (warning) => warning.type === "sales_total_mismatch",
                ) && "text-warning",
              )}
            >
              {t("Expected")} {formatAmount(row.original.expectedTotalSales)}
            </DataTableSecondaryText>
          </div>
        ),
        filterFn: "inNumberRange",
        meta: {
          label: t("Total (Z)"),
          variant: "range",
          rangeFormatter: formatAmount,
        },
      },
      {
        id: "cardSales",
        accessorKey: "cardSales",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Card/Bank")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5 text-right">
            <DataTableAmountText className="block text-primary">
              {formatAmount(row.original.cardSales)}
            </DataTableAmountText>
            <DataTableSecondaryText
              className={cn(
                "block tabular-nums",
                row.original.warnings.some(
                  (warning) => warning.type === "card_sales_mismatch",
                ) && "text-warning",
              )}
            >
              {t("Expected")}{" "}
              {formatAmount(
                row.original.expectedCardSales ??
                  getExpectedCardBankSales(
                    row.original.expectedTotalSales,
                    row.original.expectedCashSales,
                  ),
              )}
            </DataTableSecondaryText>
          </div>
        ),
        filterFn: "inNumberRange",
        meta: {
          label: t("Card/Bank"),
          variant: "range",
          rangeFormatter: formatAmount,
        },
      },
      {
        id: "cashSales",
        accessorKey: "cashSales",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Cash")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5 text-right">
            <DataTableAmountText className="block text-primary">
              {formatAmount(row.original.cashSales)}
            </DataTableAmountText>
            <DataTableSecondaryText className="block tabular-nums">
              {t("Expected")} {formatAmount(row.original.expectedCashSales)}
            </DataTableSecondaryText>
          </div>
        ),
        filterFn: "inNumberRange",
        meta: {
          label: t("Cash"),
          variant: "range",
          rangeFormatter: formatAmount,
        },
      },
      {
        // The drawer itself: closing cash (reconciliation target) over the
        // opening float it started from.
        id: "register",
        accessorFn: (closure) => Number(closure.closingCash || 0),
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Register")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5 text-right">
            <DataTableAmountText
              className={cn(
                "block",
                row.original.warnings.some(
                  (warning) => warning.type === "cash_total_mismatch",
                ) && "text-warning",
              )}
            >
              {formatAmount(Number(row.original.closingCash || 0))}
            </DataTableAmountText>
            <DataTableSecondaryText className="block tabular-nums">
              {t("Opening")} {formatAmount(Number(row.original.openingCash || 0))}
            </DataTableSecondaryText>
          </div>
        ),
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
            <Badge variant="success">{t("Reconciled")}</Badge>
          ),
        meta: { label: t("Reconciliation") },
      },
    ];

    if (canManage) {
      defs.push({
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => (
          <div
            className="flex items-center justify-end gap-1"
            onClick={(event) => event.stopPropagation()}
          >
            <DataTableIconActionButton
              aria-label={t("Edit Closure")}
              onClick={() => onEdit(row.original)}
            >
              <Pencil className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              tone="danger"
              aria-label={t("Delete")}
              onClick={() => handleDelete(row.original)}
            >
              <Trash2 className="h-4 w-4" />
            </DataTableIconActionButton>
          </div>
        ),
        enableSorting: false,
        enableHiding: false,
        size: 88,
      });
    }
    return defs;
  }, [canManage, locationNames, onEdit, periodFilterOptions]);

  const table = useReactTable({
    data: closures,
    columns,
    getRowId: (row) => String(row.id),
    initialState: {
      sorting: [{ id: "date", desc: true }],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Filter-only column — never rendered as a table column.
      columnVisibility: { period: false },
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
    <DataTableDisplayPanel icon={Eye}
      className="w-80">
      <div className="space-y-3">
        {suggestionToggle}
      </div>
    </DataTableDisplayPanel>
  );

  const suggestionRows = visibleSuggestions.map((suggestion) => {
    const isAccepting = acceptingDate === suggestion.date;
    const closingCash = roundAmount(baseRegisterAmount + suggestion.cashSales);
    const expectedCash = suggestion.cashSales;
    const expectedCardBankSales = getExpectedCardBankSales(
      suggestion.totalSales,
      expectedCash,
    );
    // Mirrors the merged data columns: [declared, second-line label, second-line amount].
    const stackedAmounts: Array<[number, string, number]> = [
      [suggestion.totalSales, t("Expected"), suggestion.totalSales],
      [suggestion.cardSales, t("Expected"), expectedCardBankSales],
      [suggestion.cashSales, t("Expected"), expectedCash],
      [closingCash, t("Opening"), baseRegisterAmount],
    ];

    return (
      <TableRow
        key={`suggestion-${suggestion.date}`}
        // korvin-dt-row-muted keeps the sticky actions cell matching the
        // muted tint (see index.css) instead of a white gap.
        className="korvin-dt-row-muted bg-muted/30 text-muted-foreground"
      >
        <TableCell>
          <DataTableDateText className="text-muted-foreground">
            {formatDateDisplay(suggestion.date)}
          </DataTableDateText>
        </TableCell>
        {stackedAmounts.map(([amount, label, secondary], index) => (
          <TableCell key={`${suggestion.date}-${index}`} className="text-right">
            <div className="space-y-0.5">
              <DataTableAmountText className="block text-muted-foreground">
                {formatAmount(amount)}
              </DataTableAmountText>
              <DataTableSecondaryText className="block tabular-nums">
                {label} {formatAmount(secondary)}
              </DataTableSecondaryText>
            </div>
          </TableCell>
        ))}
        <TableCell>
          <Badge variant="secondary">{t("Suggested")}</Badge>
        </TableCell>
        {canManage ? (
          <DataTableActionsCell>
            <DataTableIconActionButton
              aria-label={t("Accept suggestion")}
              onClick={() => void handleAcceptSuggestion(suggestion)}
              disabled={isAccepting}
            >
              <Check className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              tone="danger"
              aria-label={t("Dismiss suggestion")}
              onClick={() => handleDismissSuggestion(suggestion.date)}
              disabled={isAccepting}
            >
              <X className="h-4 w-4" />
            </DataTableIconActionButton>
          </DataTableActionsCell>
        ) : null}
      </TableRow>
    );
  });

  if (closures.length === 0 && visibleSuggestions.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="register-closure" className="h-10 w-10" />}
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
        summaryLabel={t("register closures")}
        beforeRows={suggestionRows}
        emptyContent={visibleSuggestions.length > 0 ? null : undefined}
        onRowClick={handleRowClick}
        rowClassName={(closure) =>
          cn(
            // korvin-dt-row-attention mirrors this warning hover onto the
            // pinned actions cell (see index.css).
            closure.warnings.length > 0 &&
              "cursor-pointer korvin-dt-row-attention hover:bg-warning/5",
            closure.warnings.length === 0 && "cursor-default",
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
      />
    </>
  );
};

export default RegisterClosuresTable;
