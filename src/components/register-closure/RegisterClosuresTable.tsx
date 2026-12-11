import { useId, useMemo, useState, type Ref } from "react";
import type { ColumnDef, ColumnFiltersState, Table } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { FieldToggle } from "@/components/ui/field";
import { PencilIcon, TrashIcon, CheckIcon, EyeIcon, XIcon } from "@/components/ui/phosphor-icons";
import { useRowDelete } from "@/hooks/use-row-delete";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatDate } from "@/lib/formats";
import { t, useLanguage } from "@/lib/i18n";
import { formatISO, subDays, subMonths } from "date-fns";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import RegisterClosureWarningDialog from "./RegisterClosureWarningDialog";
import { deleteRegisterClosure, saveRegisterClosure } from "@/lib/storage";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import {
  DataTableDisplayPanel,
  DataTableToolbar,
} from "@/components/ui/data-table/data-table-toolbar";
import {
  DataTableAmountText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import type { RegisterClosureRecord } from "./RegisterClosureDialog";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { roundMoney as roundAmount } from "@/shared/tax-engine";
import type { RpcResult } from "@/lib/rpc-api";

/* ── Types ─────────────────────────────────────────────────────────── */

/** A day with sales and no closure yet, as registerClosures.listRegisterClosures suggests it. */
export type ClosureSuggestion = RpcResult<"registerClosures.listRegisterClosures">["suggestions"][number];

/** A closure, or a day with sales and no closure yet (`suggestion`), drawn as the closure accepting it would save. */
export type ClosureRow = RegisterClosureRecord & { suggestion?: ClosureSuggestion };

/** A saved closure, not a suggested day: what the page's CSV export writes. */
export const isSavedClosure = (row: ClosureRow): boolean => !row.suggestion;

interface RegisterClosuresTableProps {
  closures: RegisterClosureRecord[];
  suggestions: ClosureSuggestion[];
  baseRegisterAmount: number;
  /** LOC- publicId → display name, for each closure's Location column. */
  locationNames?: Record<string, string>;
  onEdit: (closure: RegisterClosureRecord) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
  /** The table, for the page's CSV export (DataTable `instanceRef`). */
  instanceRef?: Ref<Table<ClosureRow>>;
}

/* ── Helpers ───────────────────────────────────────────────────────── */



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
  instanceRef,
}: RegisterClosuresTableProps) => {
  const language = useLanguage();
  const { formatAmount, currencyCode } = useOrganizationCurrency();
  const [showSuggestions, setShowSuggestions] = useState(true);
  const suggestionsId = useId();
  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<string>>(
    new Set(),
  );
  const [acceptingDate, setAcceptingDate] = useState<string | null>(null);
  const remove = useRowDelete<ClosureRow>(closures, (closure) => deleteRegisterClosure(closure.id), {
    rowId: (closure) => String(closure.id),
    name: (closure) => `${formatDateDisplay(closure.date)} — ${formatAmount(closure.totalSales)}`,
  });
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
    [language],
  );

  // ── Suggestion toggle (Display dropdown) ─────────────────────────
  const suggestionToggle = (
    <FieldToggle
      label={t("Show suggestions")}
      description={t("Show days with sales but no register closure record.")}
      htmlFor={suggestionsId}
    >
      <Switch id={suggestionsId} checked={showSuggestions} onCheckedChange={setShowSuggestions} />
    </FieldToggle>
  );

  // ── Rows: the closures, then the suggestions still showing ────────
  // A suggestion is a row like any other, so it sorts, filters and follows
  // the visible columns with the closures.
  const rows = useMemo<ClosureRow[]>(() => {
    if (!showSuggestions) return closures;
    const suggested = suggestions
      .filter((suggestion) => !dismissedSuggestions.has(suggestion.date))
      .map((suggestion) => ({
        id: `suggestion-${suggestion.date}`,
        date: suggestion.date,
        openingCash: baseRegisterAmount,
        cashSales: suggestion.cashSales,
        cardSales: suggestion.cardSales,
        totalSales: suggestion.totalSales,
        closingCash: roundAmount(baseRegisterAmount + suggestion.cashSales),
        expectedTotalSales: suggestion.totalSales,
        expectedCashSales: suggestion.cashSales,
        expectedCardSales: getExpectedCardBankSales(suggestion.totalSales, suggestion.cashSales),
        warnings: [],
        createdAt: 0,
        suggestion,
      }));
    return [...closures, ...suggested];
  }, [closures, suggestions, showSuggestions, dismissedSuggestions, baseRegisterAmount]);

  // ── Handlers ─────────────────────────────────────────────────────
  // A closure that is off opens its warnings first (they lead on to editing); any other opens its edit.
  const handleRowClick = (closure: ClosureRow) => {
    if (closure.warnings.length > 0) setWarningDialog({ open: true, closure });
    else onEdit(closure);
  };

  const handleAcceptSuggestion = async (suggestion: ClosureSuggestion) => {
    setAcceptingDate(suggestion.date);
    try {
      const closingCash = roundAmount(baseRegisterAmount + suggestion.cashSales);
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

  const columns = useMemo<ColumnDef<ClosureRow>[]>(() => {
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
      amount: (closure: ClosureRow) => number,
      expected: (closure: ClosureRow) => number,
      mismatch?: string,
    ): ColumnDef<ClosureRow> => ({
      id,
      accessorFn: amount,
      cell: ({ row }) => {
        const off = mismatch ? mismatched(row.original, mismatch) : false;
        return (
          <DataTableAmountText
            className={off ? "text-warning-foreground" : row.original.suggestion ? "text-muted-foreground" : undefined}
            title={off ? `${t("Expected")} ${formatAmount(expected(row.original))}` : undefined}
          >
            {formatAmount(amount(row.original))}
          </DataTableAmountText>
        );
      },
      filterFn: "inNumberRange",
      meta: { label, align: "right", variant: "range", rangeFormatter: formatAmount, money: true },
    });

    /** What the recorded sales (or the float) say, hidden until asked for under Columns. */
    const counterpart = (
      id: string,
      label: string,
      amount: (closure: ClosureRow) => number,
    ): ColumnDef<ClosureRow> => ({
      id,
      accessorFn: amount,
      cell: ({ row }) => (
        <DataTableSecondaryText className="font-mono tabular-nums">{formatAmount(amount(row.original))}</DataTableSecondaryText>
      ),
      meta: { label, align: "right", money: true },
    });

    const defs: ColumnDef<ClosureRow>[] = [
      {
        id: "date",
        accessorKey: "date",
        cell: ({ row }) => <DataTableDateText>{formatDateDisplay(row.original.date)}</DataTableDateText>,
        enableHiding: false,
        meta: {
          label: t("Date"),
          variant: "text",
          search: (closure) => [
            closure.date,
            formatDateDisplay(closure.date),
            closure.locationId ? locationNames?.[closure.locationId] : undefined,
            closure.notes,
          ],
          placeholder: t("Search by date or notes..."),
        },
      },
      {
        // One closure per location per day: the location is part of the row's identity.
        id: "location",
        accessorFn: (closure) => (closure.locationId ? (locationNames?.[closure.locationId] ?? "") : ""),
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
        meta: { label: t("Register"), align: "right", money: true },
      },
      {
        id: "reconciliation",
        accessorFn: (closure) => closure.warnings.length,
        cell: ({ row }) =>
          row.original.suggestion ? (
            <Badge tone="neutral">{t("Suggested")}</Badge>
          ) : row.original.warnings.length ? (
            <Badge tone="warning">
              {row.original.warnings.length}{" "}
              {row.original.warnings.length === 1
                ? t("warning")
                : t("Warnings").toLowerCase()}
            </Badge>
          ) : (
            // The rule, so it stays quiet: only a day that is off takes a colour.
            <Badge tone="neutral" icon={CheckIcon}>{t("Reconciled")}</Badge>
          ),
        meta: {
          label: t("Reconciliation"),
          exportValue: (closure) =>
            closure.suggestion
              ? t("Suggested")
              : closure.warnings.length
                ? `${closure.warnings.length} ${closure.warnings.length === 1 ? t("warning") : t("Warnings").toLowerCase()}`
                : t("Reconciled"),
        },
      },
      {
        id: "notes",
        accessorFn: (closure) => closure.notes?.trim() ?? "",
        cell: ({ getValue }) =>
          getValue<string>() ? <DataTableSecondaryText>{getValue<string>()}</DataTableSecondaryText> : <DataTablePlaceholder />,
        enableSorting: false,
        meta: { label: t("Notes"), truncate: true },
      },
    ];

    defs.push(
      rowActionsColumn<ClosureRow>((row) => {
        const { suggestion } = row;
        if (suggestion) {
          const isAccepting = acceptingDate === suggestion.date;
          return (
            <>
              <IconActionButton
                aria-label={t("Accept suggestion")}
                onClick={() => void handleAcceptSuggestion(suggestion)}
                disabled={isAccepting}
              >
                <CheckIcon />
              </IconActionButton>
              <IconActionButton
                aria-label={t("Dismiss suggestion")}
                onClick={() => handleDismissSuggestion(suggestion.date)}
                disabled={isAccepting}
              >
                <XIcon />
              </IconActionButton>
            </>
          );
        }
        return (
          <>
            <IconActionButton aria-label={t("Edit Closure")} onClick={() => onEdit(row)}>
              <PencilIcon />
            </IconActionButton>
            <IconActionButton tone="danger" aria-label={t("Delete")} onClick={() => remove.ask(row)}>
              <TrashIcon />
            </IconActionButton>
          </>
        );
      }),
    );
    return defs;
  }, [locationNames, onEdit, periodFilterOptions, currencyCode, acceptingDate, baseRegisterAmount, remove.ask, language]);

  const table = useDataTable({
    data: rows,
    columns,
    getRowId: (row) => String(row.id),
    initialState: {
      sorting: [{ id: "date", desc: true }],
      // Filter-only column — never rendered as a table column.
      columnVisibility: {
        period: false,
        // What the sales and the float say is a click away, under Columns.
        expectedTotalSales: false,
        expectedCardSales: false,
        expectedCashSales: false,
        openingCash: false,
        notes: false,
      },
    },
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

  return (
    <>
      <DataTable
        table={table}
        filterRequest={filterRequest}
        instanceRef={instanceRef}
        summaryLabel={t("register closures")}
        pendingRowIds={remove.pendingRowIds}
        onRowClick={handleRowClick}
        rowClickable={(row) => !row.suggestion}
        rowTone={(row) => (row.suggestion ? "muted" : row.warnings.length > 0 ? "attention" : undefined)}
      >
        <DataTableToolbar table={table}>{displayDropdown}</DataTableToolbar>
      </DataTable>

      <DeleteConfirmDialog {...remove.dialogProps} title={t("Delete register closure?")} />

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
