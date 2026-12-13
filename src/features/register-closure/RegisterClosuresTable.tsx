import { useId, useMemo, useState, type Ref } from "react";
import type { ColumnDef, ColumnFiltersState, Table } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { FieldToggle } from "@/components/ui/field";
import { PencilIcon, TrashIcon, CheckIcon, EyeIcon, XIcon } from "@/components/ui/phosphor-icons";
import { useRowDelete } from "@/hooks/use-row-delete";
import { businessToday, dateValueOf, formatDate, formatMoney, parseDateValue, useDisplayMemo, weekStartsOn } from "@/lib/formats";
import { DATE_PERIODS } from "@/lib/date-periods";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import RegisterClosureWarningDialog from "./RegisterClosureWarningDialog";
import { deleteRegisterClosure, saveRegisterClosure } from "./register-closures-storage";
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
import { roundMoney } from "@/shared/rounding";
import type { RpcResult } from "@/lib/rpc-api";
import { errorToast } from "@/lib/errors";
import { useEventCallback } from "@/hooks/use-event-callback";
import { Figure } from "@/components/ui/figure";
import { TONE_TEXT } from "@/components/ui/tone";
import { recordSavedToast } from "@/lib/record-toasts";
import { RECORD_WORDING } from "@/lib/record-wording";

/** A day with sales and no closure yet, as registerClosures.listRegisterClosures suggests it. */
export type ClosureSuggestion = RpcResult<"registerClosures.listRegisterClosures">["suggestions"][number];

/** A closure, or a day with sales and no closure yet (`suggestion`), drawn as the closure accepting it would save. */
export type ClosureRow = RegisterClosureRecord & { suggestion?: ClosureSuggestion };

/** A saved closure, not a suggested day: what the page's CSV export writes. */
/** A closure's amount in the currency it was made in. */
const rowAmount = (closure: ClosureRow, amount: number) => formatMoney(amount, closure.currency);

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
  /** The table, for a reader outside it (DataTable `instanceRef`). */
  instanceRef?: Ref<Table<ClosureRow>>;
}

const warningCount = (count: number) => t("{{count}} warnings", { count });


const getExpectedCardBankSales = (
  totalSales: number,
  expectedCashSales: number,
  currency?: string | null,
) => roundMoney(totalSales - expectedCashSales, currency);

const formatDateDisplay = (stored: string) => {
  const date = parseDateValue(dateValueOf(stored));
  return date ? formatDate(date) : stored;
};

const PERIOD_FILTERS = ["7d", "30d", "3m", "6m", "1y"] as const;

const RegisterClosuresTable = ({
  closures,
  suggestions,
  baseRegisterAmount,
  locationNames,
  onEdit,
  filterRequest,
  instanceRef,
}: RegisterClosuresTableProps) => {
  const { timeZone } = useBusiness();
  const { currencyCode, formatAmount } = useBusinessCurrency();
  const [showSuggestions, setShowSuggestions] = useState(true);
  const suggestionsId = useId();
  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<string>>(
    new Set(),
  );
  const [acceptingDate, setAcceptingDate] = useState<string | null>(null);
  const remove = useRowDelete<ClosureRow>(closures, (closure, options) => deleteRegisterClosure(closure.id, options), {
    kind: "register_closure",
    rowId: (closure) => closure.id,
    name: (closure) => `${formatDateDisplay(closure.date)} — ${rowAmount(closure, closure.totalSales)}`,
  });
  const askDelete = remove.ask;
  const [warningDialog, setWarningDialog] = useState<{
    open: boolean;
    closure: RegisterClosureRecord | null;
  }>({ open: false, closure: null });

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
        closingCash: roundMoney(baseRegisterAmount + suggestion.cashSales, currencyCode),
        expectedTotalSales: suggestion.totalSales,
        expectedCashSales: suggestion.cashSales,
        expectedCardSales: getExpectedCardBankSales(suggestion.totalSales, suggestion.cashSales, currencyCode),
        warnings: [],
        locationId: null,
        currency: currencyCode,
        notes: undefined,
        version: 0,
        createdAt: 0,
        updatedAt: 0,
        deletedAt: null,
        suggestion,
      }));
    return [...closures, ...suggested];
  }, [closures, suggestions, showSuggestions, dismissedSuggestions, baseRegisterAmount, currencyCode]);

  // A closure that is off opens its warnings first (they lead on to editing); any other opens its edit.
  const handleRowClick = (closure: ClosureRow) => {
    if (closure.warnings.length > 0) setWarningDialog({ open: true, closure });
    else onEdit(closure);
  };

  const handleAcceptSuggestion = useEventCallback(async (suggestion: ClosureSuggestion) => {
    setAcceptingDate(suggestion.date);
    try {
      const closingCash = roundMoney(baseRegisterAmount + suggestion.cashSales, currencyCode);
      await saveRegisterClosure({
        date: suggestion.date,
        openingCash: baseRegisterAmount,
        cashSales: suggestion.cashSales,
        cardSales: suggestion.cardSales,
        totalSales: suggestion.totalSales,
        closingCash,
      });
      recordSavedToast("register_closure", { isNew: true, name: formatDateDisplay(suggestion.date) });
    } catch (error) {
      errorToast(t("Couldn't save"), error);
    } finally {
      setAcceptingDate(null);
    }
  });

  const handleDismissSuggestion = (date: string) => {
    setDismissedSuggestions((prev) => new Set(prev).add(date));
  };

  const columns = useDisplayMemo<ColumnDef<ClosureRow>[]>(() => {
    const mismatched = (closure: RegisterClosureRecord, type: string) =>
      closure.warnings.some((warning) => warning.type === type);
    const expectedCard = (closure: RegisterClosureRecord) =>
      closure.expectedCardSales ??
      getExpectedCardBankSales(closure.expectedTotalSales, closure.expectedCashSales, closure.currency);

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
            className={off ? TONE_TEXT.warning : row.original.suggestion ? TONE_TEXT.neutral : undefined}
            title={off ? t("Expected {{amount}}", { amount: rowAmount(row.original, expected(row.original)) }) : undefined}
          >
            {rowAmount(row.original, amount(row.original))}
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
        <DataTableSecondaryText><Figure>{rowAmount(row.original, amount(row.original))}</Figure></DataTableSecondaryText>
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
          placeholder: t(RECORD_WORDING.register_closure.search),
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
          const period = PERIOD_FILTERS.find((id) => id === selected[0]);
          if (!period) return true;
          return row.getValue<string>(columnId) >= DATE_PERIODS[period].range(businessToday(timeZone), weekStartsOn()).from;
        },
        enableSorting: false,
        enableHiding: false,
        meta: {
          label: t("Period"),
          variant: "select",
          options: PERIOD_FILTERS.map((id) => ({ value: id, label: t(DATE_PERIODS[id].label) })),
        },
      },
      declared("totalSales", t("Total (Z)"), (c) => c.totalSales, (c) => c.expectedTotalSales, "sales_total_mismatch"),
      counterpart("expectedTotalSales", t("Expected total sales"), (c) => c.expectedTotalSales),
      declared("cardSales", t("Card/bank"), (c) => c.cardSales, expectedCard, "card_sales_mismatch"),
      counterpart("expectedCardSales", t("Expected card/bank sales"), expectedCard),
      declared("cashSales", t("Cash"), (c) => c.cashSales, (c) => c.expectedCashSales),
      counterpart("expectedCashSales", t("Expected cash sales"), (c) => c.expectedCashSales),
      counterpart("openingCash", t("Opening cash"), (c) => c.openingCash || 0),
      {
        // The drawer itself: the closing cash that is reconciled.
        ...declared(
          "register",
          t("Register"),
          (c) => c.closingCash || 0,
          (c) => roundMoney((c.openingCash || 0) + c.cashSales, c.currency ?? currencyCode),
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
            <Badge tone="warning">{warningCount(row.original.warnings.length)}</Badge>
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
                ? warningCount(closure.warnings.length)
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
            <IconActionButton aria-label={t(RECORD_WORDING.register_closure.edit)} onClick={() => onEdit(row)}>
              <PencilIcon />
            </IconActionButton>
            <IconActionButton tone="danger" aria-label={t(RECORD_WORDING.register_closure.delete)} onClick={() => askDelete(row)}>
              <TrashIcon />
            </IconActionButton>
          </>
        );
      }),
    ];
    return defs;
  }, [locationNames, onEdit, acceptingDate, timeZone, currencyCode, formatAmount, handleAcceptSuggestion, askDelete]);

  const table = useDataTable({
    data: rows,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "date", desc: true }],
      columnVisibility: {
        period: false, // filter-only: never drawn as a column
        // What the sales and the float say is a click away, under Columns.
        expectedTotalSales: false,
        expectedCardSales: false,
        expectedCashSales: false,
        openingCash: false,
        notes: false,
      },
    },
  });

  return (
    <>
      <DataTable
        table={table}
        filterRequest={filterRequest}
        instanceRef={instanceRef}
        pendingRowIds={remove.pendingRowIds}
        onRowClick={handleRowClick}
        rowClickable={(row) => !row.suggestion}
        rowTone={(row) => (row.suggestion ? "muted" : row.warnings.length > 0 ? "attention" : undefined)}
      >
        <DataTableToolbar table={table} exportName="register-closures" exportInclude={isSavedClosure}>
          {/* Suggestion visibility is no column, so it sits behind Display, beside Columns. */}
          <DataTableDisplayPanel icon={EyeIcon} className="w-80">
            <FieldToggle
              label={t("Show suggestions")}
              description={t("Show days with sales but no register closure record.")}
              htmlFor={suggestionsId}
            >
              <Switch id={suggestionsId} checked={showSuggestions} onCheckedChange={setShowSuggestions} />
            </FieldToggle>
          </DataTableDisplayPanel>
        </DataTableToolbar>
      </DataTable>

      <DeleteConfirmDialog {...remove.dialogProps} title={t(RECORD_WORDING.register_closure.delete)} />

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
