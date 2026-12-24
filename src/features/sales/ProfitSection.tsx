// The Sales page's Profit tab: what was sold less what those goods had cost, without tax, by item,
// customer and month (reports.getProfit), with the expenses beside it. The service leaves out of the
// profit what it cannot know, sales whose goods have no known cost, and so does every figure here.
import { useMemo, useState, type ReactNode } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableAmountText, DataTableNumericText, DataTablePlaceholder, DataTablePrimaryText } from "@/components/ui/data-table-content";
import { Figure } from "@/components/ui/figure";
import { LabelValue } from "@/components/ui/label-value";
import { MarginFigure } from "@/components/ui/margin-figure";
import { Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { PeriodPicker } from "@/components/ui/period-picker";
import { CalculatorIcon, CoinsIcon } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ZeroState } from "@/components/ui/state";
import { TONE_TEXT } from "@/components/ui/tone";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { BILL_FILTERS } from "@/features/purchase-orders/purchase-order-ui";
import { saveCostsIncludeTax } from "@/features/settings/settings-storage";
import { useSave } from "@/hooks/use-save";
import { DATE_PERIODS } from "@/lib/date-periods";
import { errorText } from "@/lib/errors";
import { MONTH, businessToday, formatDate, formatMoney, formatNumber, formatTotalsByCurrency, useDisplayMemo } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import { moduleFilters } from "@/lib/modules";
import { api, type RpcResult } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { walkInLabel } from "@/lib/walk-in";
import { profitMargin } from "@/shared/margin";
import { roundTo } from "@/shared/rounding";

type Profit = RpcResult<"reports.getProfit">;
type Figures = Pick<Profit["totals"], "net" | "knownNet" | "serviceNet" | "unknownNet" | "cost" | "profit">;
type ProfitRow = Figures & { key: string; name?: string; quantity?: number; expenses?: number };

const GROUPINGS = {
  item: { label: "Item", rows: (profit: Profit): ProfitRow[] => profit.byItem },
  customer: { label: "Customer", rows: (profit: Profit): ProfitRow[] => profit.byCustomer },
  month: { label: "Month", rows: (profit: Profit): ProfitRow[] => profit.byMonth },
};
type Grouping = keyof typeof GROUPINGS;

/** What the profit was made on: the sales whose cost is known, and the services. */
const madeOn = ({ knownNet, serviceNet }: Figures) => knownNet + serviceNet;

/** Asked once, in place of the figures: the same number means two things until the business has said. */
function CostsQuestion() {
  const { saving, save, conflictDialog } = useSave();
  const answer = (includeTax: boolean) => void save((atVersion) => saveCostsIncludeTax(includeTax, atVersion));
  return (
    <>
      <ZeroState
        icon={<CalculatorIcon />}
        title={t("Do the costs you type include tax?")}
        description={
          <>
            {t("What you pay, as you type it: an item's cost, a supplier's price, the prices on an order and what a vehicle cost. After a change, an open order's total follows the next time you save it.")}{" "}
            {t("Profit is worked out without tax. You can change your answer in Settings.")}
          </>
        }
        action={
          <>
            <Button variant="outline" disabled={saving} onClick={() => answer(true)}>
              {t("Yes, they include tax")}
            </Button>
            <Button variant="outline" disabled={saving} onClick={() => answer(false)}>
              {t("No, they are without tax")}
            </Button>
          </>
        }
      />
      {conflictDialog}
    </>
  );
}

export function ProfitSection() {
  const { timeZone } = useBusiness();
  const { currencyCode, formatAmount } = useBusinessCurrency();
  const [range, setRange] = useState<{ from?: string; to?: string }>(() => DATE_PERIODS.year.range(businessToday(timeZone)));
  const [by, setBy] = useState<Grouping>("item");
  const { from = "", to = "" } = range;
  const { data: profit, error, refetch } = useRpcQuery(api.reports.getProfit, { from, to }, { enabled: from !== "" && to !== "", placeholderData: keepPreviousData });
  if (profit?.costsIncludeTax === null) return <CostsQuestion />;

  const failed = error !== null && profit === undefined;
  const totals = profit?.totals;
  const margin = totals ? profitMargin(madeOn(totals), totals.cost) : null;
  const nothing = profit && profit.byMonth.length === 0 && profit.otherCurrencies.length === 0;

  const loading = totals === undefined;
  const figure = (amount: number | undefined) => formatAmount(amount ?? 0);
  // Returns can bring either below zero, where there is no share of a total.
  const share = totals && totals.unknownNet >= 0 && totals.net > 0 && totals.unknownNet <= totals.net;

  return (
    <>
      <PeriodPicker className="px-[var(--radius-lg)] pt-1" value={range} onChange={setRange} />
      {nothing ? (
        <ZeroState icon={<CoinsIcon />} title={t("Nothing was sold or spent in this period")} />
      ) : (
        <>
          {failed ? null : (
            <div className="kleaf-metric-grid" data-figures="long">
              <MetricTile
                title={t("Net sales")}
                loading={loading}
                value={figure(totals?.net)}
                hint={totals?.serviceNet ? labelValue(t("Services"), figure(totals.serviceNet)) : undefined}
              />
              <MetricTile
                title={t("Gross profit")}
                loading={loading}
                value={figure(totals?.profit)}
                unit={margin === null ? undefined : t("{{percent}} margin", { percent: formatNumber(margin / 100, { style: "percent", maximumFractionDigits: 1 }) })}
                hint={totals?.cost ? labelValue(t("Cost of goods"), figure(totals.cost)) : undefined}
              />
              <MetricTile
                variant="progress"
                title={t("Cost not known")}
                loading={loading}
                value={figure(totals?.unknownNet)}
                unit={share ? ofTotal(figure(totals.net)) : undefined}
                chart={share ? <Meter part={totals.unknownNet} total={totals.net} /> : undefined}
              />
              <MetricTile
                title={t("Expenses")}
                loading={loading}
                value={figure(totals?.expenses)}
                hint={t("Not taken off the profit")}
                {...moduleFilters("suppliers-orders", "expenses", BILL_FILTERS.expenses)}
              />
            </div>
          )}
          <SectionHeader
            description={profit ? <ProfitNotes profit={profit} currency={currencyCode} /> : undefined}
            actions={
              <SegmentedControl
                ariaLabel={t("Group by")}
                value={by}
                onValueChange={setBy}
                items={(Object.keys(GROUPINGS) as Grouping[]).map((value) => ({ value, label: t(GROUPINGS[value].label), content: t(GROUPINGS[value].label) }))}
              />
            }
          />
          {/* Each grouping has its own order and columns. */}
          <ProfitTable
            key={by}
            by={by}
            profit={profit}
            currency={currencyCode}
            error={failed ? errorText(error) : undefined}
            onRetry={() => void refetch()}
          />
        </>
      )}
    </>
  );
}

/** What the figures leave out, and what to do about it. */
function ProfitNotes({ profit: { totals, otherCurrencies }, currency }: { profit: Profit; currency: string | null }) {
  const notes: ReactNode[] = [
    totals.unknownNet !== 0 &&
      t("Cost not known is what you sold without a known cost for its goods, and is not counted as profit: from now on, sell the product from a stock item and receive its orders with prices."),
    totals.serviceNet !== 0 && t("Services have no goods in them, so all they bring in is profit."),
    t("Expenses are shown as you typed them."),
    otherCurrencies.length > 0 && (
      <LabelValue label={t("Net sales in other currencies, not in these figures")}>
        <Figure>{formatTotalsByCurrency(otherCurrencies, currency)}</Figure>
      </LabelValue>
    ),
  ];
  return notes.filter(Boolean).map((note, index) => (
    <span key={index} className="block">
      {note}
    </span>
  ));
}

function ProfitTable({ by, profit, currency, error, onRetry }: { by: Grouping; profit: Profit | undefined; currency: string | null; error?: string; onRetry: () => void }) {
  const rows = useMemo(() => (profit ? GROUPINGS[by].rows(profit) : []), [profit, by]);
  const columns = useDisplayMemo<ColumnDef<ProfitRow>[]>(() => {
    const nameOf = ({ key, name }: ProfitRow) =>
      by === "month" ? formatDate(`${key}-01`, MONTH) : name || (by === "customer" && !key ? walkInLabel() : "—");
    /** An amount, or a dash where there is none. */
    const amount = (id: keyof Figures | "expenses", label: string): ColumnDef<ProfitRow> => ({
      id,
      accessorFn: (row) => row[id] ?? 0,
      cell: ({ row: { original } }) => {
        const value = original[id];
        return value ? (
          <DataTableAmountText className={value < 0 ? TONE_TEXT.danger : undefined}>{formatMoney(value, currency)}</DataTableAmountText>
        ) : (
          <DataTablePlaceholder />
        );
      },
      meta: { label, align: "right", money: true },
    });
    return [
      {
        id: "name",
        // A month sorts, and is written to the file, as 2026-06.
        accessorFn: (row) => (by === "month" ? row.key : nameOf(row)),
        cell: ({ row }) => <DataTablePrimaryText>{nameOf(row.original)}</DataTablePrimaryText>,
        enableHiding: false,
        meta: { label: t(GROUPINGS[by].label), variant: "text", truncate: true, tooltip: nameOf, search: (row) => [nameOf(row)] },
      },
      ...(by === "item"
        ? [{
            id: "quantity",
            accessorFn: (row) => row.quantity,
            cell: ({ row }) => <DataTableNumericText>{formatNumber(row.original.quantity)}</DataTableNumericText>,
            meta: { label: t("Quantity"), align: "right" },
          } satisfies ColumnDef<ProfitRow>]
        : []),
      amount("net", t("Net sales")),
      amount("cost", t("Cost of goods")),
      amount("profit", t("Gross profit")),
      {
        id: "margin",
        // Undefined where there is none, so those rows sort last.
        accessorFn: (row) => profitMargin(madeOn(row), row.cost) ?? undefined,
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1.5">
            <MarginFigure price={madeOn(row.original)} cost={row.original.cost} />
          </span>
        ),
        meta: {
          label: t("Profit margin"),
          align: "right",
          exportValue: (row) => {
            const margin = profitMargin(madeOn(row), row.cost);
            return margin === null ? undefined : roundTo(margin, 1);
          },
        },
      },
      amount("unknownNet", t("Cost not known")),
      ...(by === "month" ? [amount("expenses", t("Expenses"))] : []),
    ];
  }, [by, currency]);

  const table = useDataTable({
    data: rows,
    columns,
    getRowId: (row) => row.key,
    initialState: { sorting: [by === "month" ? { id: "name", desc: false } : { id: "profit", desc: true }] },
  });

  return (
    <DataTable table={table} loading={profit === undefined && !error} error={error} onRetry={onRetry}>
      <DataTableToolbar table={table} exportName={`profit-by-${by}`} />
    </DataTable>
  );
}
