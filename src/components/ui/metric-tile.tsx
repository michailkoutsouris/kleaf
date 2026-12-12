import * as React from "react";
import { Link, type To } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CompareBars, DayBars, Sparkline } from "@/components/ui/metric-charts";
import { ArrowDownIcon, ArrowUpIcon, CheckCircleIcon, CaretRightIcon, type PhosphorIcon, MinusIcon } from "@/components/ui/phosphor-icons";
import { Skeleton } from "@/components/ui/skeleton";
import { TONE_TEXT, TONE_TINT, type Tone } from "@/components/ui/tone";
import { showsHiddenAmount } from "@/lib/discreet-mode";
import { numberFormat } from "@/lib/formats";
import { t } from "@/lib/i18n";
import {
  DAY_PERIODS,
  type DayPeriod,
  METRIC_PERIODS,
  type MetricPeriod,
  periodFigures,
} from "@/lib/metric-series";
import { cn } from "@/lib/utils";

/**
 * The tile family, one per kind of figure (DESIGN.md, "Metric tiles"):
 * - `standard`: a figure, its line and a small chart beside it (a sum over days, a count).
 * - `hero`: the page's one figure that matters most; two columns wide, a large figure, the change on the span before it and a wide chart.
 * - `progress`: a part of a whole ("42 of 120"), a meter with its share.
 * - `breakdown`: a whole and its parts, a split bar and a legend with each part's figure.
 * - `attention`: a count of records that want something done, the first of them by name; tinted while there are any.
 * - `compare`: this span against the one before it, two bars and the change.
 * - `status`: a short fact (a date, a name, a reading) at text size on a quiet surface.
 */
type MetricVariant = "standard" | "hero" | "progress" | "breakdown" | "attention" | "compare" | "status";

/** One record behind an attention tile's figure: its name and a quiet detail (a date, the stock left). */
export type MetricItem = { key: string; label: React.ReactNode; detail?: React.ReactNode };

/** What a tile shows: the figure, its unit, one line of context and a small chart (ui/metric-charts.tsx). */
export type MetricView = {
  value: React.ReactNode;
  /** A word after the figure, smaller ("orders", "items"); money carries its own symbol. */
  unit?: React.ReactNode;
  /** One quiet line under the figure that puts it in context (yesterday's figure under today's). */
  hint?: React.ReactNode;
  /** The picture on the right (under the figure when the tile is narrow); decorative, the figure carries the meaning. */
  chart?: React.ReactNode;
  /** The figure and the one before it as numbers: a hero or compare tile shows the change between them. */
  change?: { current: number; previous: number };
  /** An attention tile's records, all of them: the tile names the first few and counts the rest. */
  items?: readonly MetricItem[];
};

type MetricTileBase = {
  title: string;
  variant?: MetricVariant;
  /** An attention tile's colour while it has records: amber to look at soon, red when something is wrong. */
  tone?: Extract<Tone, "warning" | "danger">;
  icon?: PhosphorIcon;
  /** The figure is still loading: the figure and the chart hold skeletons, the label stays. */
  loading?: boolean;
  /** The list behind the figure, on another page: the whole tile becomes one link. */
  to?: To;
  /** The link's history state, e.g. the filters from `moduleFilters`. */
  state?: unknown;
  /** The list behind the figure, on this page (a tab, a filter): the whole tile becomes one button. */
  onSelect?: () => void;
  className?: string;
};

type MetricTileProps = MetricTileBase &
  (
    | (MetricView & { periods?: undefined; defaultPeriod?: undefined })
    | {
        /** A view per period: a switch in the corner cycles them (All time, Today, 7 days, 30 days). Only for a figure that depends on time. */
        periods: Partial<Record<MetricPeriod, MetricView>>;
        defaultPeriod?: MetricPeriod;
        value?: undefined;
        unit?: undefined;
        hint?: undefined;
        chart?: undefined;
        change?: undefined;
        items?: undefined;
      }
  );

const PERIOD_LABELS: Record<MetricPeriod, string> = {
  all: "All time",
  today: "Today",
  "7d": "7 days",
  "30d": "30 days",
};

// An attention tile names this many records; past it, one fewer and a "more" line.
const ITEMS_SHOWN = 3;

/** The change from the span before, as a signed share with an arrow: up is green, down red. Nothing when there was nothing before. */
function MetricChange({ current, previous, id }: { current: number; previous: number; id: string }) {
  if (!(previous > 0) || !Number.isFinite(current)) return null;
  const ratio = (current - previous) / previous;
  const Arrow = ratio > 0 ? ArrowUpIcon : ratio < 0 ? ArrowDownIcon : MinusIcon;
  return (
    <span
      id={id}
      className={cn("kleaf-metric-change", TONE_TEXT[ratio > 0 ? "success" : ratio < 0 ? "danger" : "neutral"])}
    >
      <Arrow aria-hidden weight="bold" />
      {numberFormat({ style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" }).format(ratio)}
    </span>
  );
}

/**
 * THE metric tile: a grey icon and the label, the figure, a line of context
 * and a picture, laid out by its `variant`. A tile with `to` or `onSelect` is
 * one focus stop that opens the list behind it; its period switch stays a
 * control of its own.
 */
const MetricTile = (props: MetricTileProps) => {
  const { title, icon: Icon, loading = false, to, state, onSelect, className, variant = "standard", tone = "warning" } = props;
  const id = React.useId();
  const available = props.periods
    ? METRIC_PERIODS.filter((period) => props.periods?.[period])
    : [];
  const [period, setPeriod] = React.useState<MetricPeriod | undefined>(
    props.defaultPeriod ?? available[0],
  );
  const current = period && available.includes(period) ? period : available[0];
  const view: MetricView = props.periods
    ? (props.periods[current!] as MetricView)
    : (props as MetricView);
  const showsChange = (variant === "hero" || variant === "compare") && view.change;
  const items = variant === "attention" ? view.items : undefined;
  const describedBy = [
    `${id}-figure`,
    showsChange ? `${id}-change` : "",
    view.hint ? `${id}-hint` : "",
    items || variant === "breakdown" || variant === "progress" ? `${id}-detail` : "",
  ]
    .filter(Boolean)
    .join(" ");
  // Discreet mode: a tile whose figure is a hidden amount blurs it, with its line and its chart, which are drawn from it.
  const hidden = showsHiddenAmount(view.value) || undefined;
  const amount = (node: React.ReactNode) => (hidden || showsHiddenAmount(node) ? "" : undefined);
  const alert = items?.length && !loading ? tone : undefined;
  const shown = items && items.length > ITEMS_SHOWN ? items.slice(0, ITEMS_SHOWN - 1) : items;

  const label = to ? (
    <Link
      to={to}
      state={state}
      className="kleaf-metric-hit"
      aria-describedby={loading ? undefined : describedBy}
    >
      {title}
    </Link>
  ) : onSelect ? (
    <button
      type="button"
      onClick={onSelect}
      className="kleaf-metric-hit"
      aria-describedby={loading ? undefined : describedBy}
    >
      {title}
    </button>
  ) : (
    title
  );

  return (
    <Card
      data-variant={variant}
      data-alert={alert}
      className={cn(
        "kleaf-metric-tile flex flex-col gap-3 p-4",
        variant === "status" && "bg-fill-sunken shadow-none",
        // The tone's tint behind the tile; its text keeps the card's colours.
        alert && [TONE_TINT[alert], "border-transparent text-card-foreground"],
        className,
      )}
    >
      {/* The period switch drops under the label when a narrow tile cannot hold both. */}
      <div className="flex min-h-6 flex-wrap items-start gap-x-2 gap-y-1">
        <div className="flex min-w-0 flex-1 basis-32 items-start gap-2">
          {/* Neutral, like every resting icon: a tile's colour would be a module's. */}
          {Icon ? (
            <Icon
              aria-hidden
              className="kleaf-metric-icon mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
          ) : null}
          {/* A label, not a heading: tiles sit under the page title and would skip a level. Two lines at most. */}
          <p className="line-clamp-2 min-w-0 flex-1 text-control font-medium leading-5 text-muted-foreground">
            {label}
          </p>
        </div>
        {available.length > 1 && current ? (
          <Button
            type="button"
            variant="quiet"
            className="kleaf-metric-period ml-auto h-6 gap-0.5 px-1.5 text-xs"
            aria-label={`${t(PERIOD_LABELS[current])}. ${t("Change the period of {{title}}", { title })}`}
            onClick={() =>
              setPeriod(
                available[(available.indexOf(current) + 1) % available.length],
              )
            }
          >
            {t(PERIOD_LABELS[current])}
            <CaretRightIcon />
          </Button>
        ) : null}
      </div>
      <div className="kleaf-metric-body">
        <div className="kleaf-metric-layout">
          {loading ? (
            <Skeleton className="kleaf-metric-figure my-1 h-5 w-24" />
          ) : (
            <p id={`${id}-figure`} className="kleaf-metric-figure" data-amount={amount(view.value)}>
              {/* The tile owns its figure's type: a number in the mono face, a status tile's reading in text. */}
              <span className={variant === "status" ? undefined : "font-mono tabular-nums"}>{view.value}</span>
              {view.unit ? (
                <span className="ml-1.5 text-control font-medium tracking-normal text-muted-foreground">
                  {view.unit}
                </span>
              ) : null}
              {showsChange ? <MetricChange id={`${id}-change`} {...view.change!} /> : null}
            </p>
          )}
          {items && !loading ? (
            <div id={`${id}-detail`} className="kleaf-metric-chart">
              {items.length === 0 ? (
                <p className="kleaf-metric-clear">
                  <CheckCircleIcon aria-hidden className={TONE_TEXT.success} />
                  {t("All clear")}
                </p>
              ) : (
                <ul className="kleaf-metric-items">
                  {shown!.map((item) => (
                    <li key={item.key}>
                      <span className="truncate">{item.label}</span>
                      {item.detail ? <span className="shrink-0 text-muted-foreground" data-amount={amount(item.detail)}>{item.detail}</span> : null}
                    </li>
                  ))}
                  {items.length > shown!.length ? (
                    <li className="text-muted-foreground">
                      {t("{{count}} more", { count: numberFormat().format(items.length - shown!.length) })}
                    </li>
                  ) : null}
                </ul>
              )}
            </div>
          ) : view.chart ? (
            <div id={variant === "breakdown" || variant === "progress" ? `${id}-detail` : undefined} className="kleaf-metric-chart" data-amount={amount(view.chart)}>
              {loading ? (
                <Skeleton className="h-10 w-full rounded-md" />
              ) : (
                view.chart
              )}
            </div>
          ) : null}
          {loading ? (
            <Skeleton className="kleaf-metric-hint h-3 w-28" />
          ) : view.hint ? (
            <p
              id={`${id}-hint`}
              data-amount={amount(view.hint)}
              className="kleaf-metric-hint truncate text-xs text-muted-foreground"
            >
              {view.hint}
            </p>
          ) : null}
        </div>
      </div>
    </Card>
  );
};

/** The span before a day period, as the line under its figure names it (a `t()` key). */
const PREVIOUS_PERIOD_LABELS: Record<DayPeriod, string> = {
  today: "Yesterday",
  "7d": "Previous 7 days",
  "30d": "Previous 30 days",
};

/** "Yesterday 12.00": the line under a day period's figure, naming the span before it. */
const previousPeriodHint = (period: DayPeriod, previous: string) => `${t(PREVIOUS_PERIOD_LABELS[period])} ${previous}`;

/**
 * A day period's view of a figure that is not a sum over days (an average
 * sale): its value, the span before it in the hint, the two side by side.
 */
function comparedPeriod(
  period: DayPeriod,
  current: number,
  previous: number,
  format: (value: number) => string,
): MetricView {
  return {
    value: format(current),
    hint: previousPeriodHint(period, format(previous)),
    change: { current, previous },
    chart: (
      <CompareBars
        current={current}
        previous={previous}
        labels={[t(PERIOD_LABELS[period]), t(PREVIOUS_PERIOD_LABELS[period])]}
      />
    ),
  };
}

/**
 * The three day-period views of a figure that is a sum over days (takings,
 * orders placed): the period's total, the same span before it as context, and
 * the days drawn as a line (money, `chart: "line"`) or a bar per day (counts).
 * `series` is a daily series of at least 60 days (lib/metric-series.ts). A
 * figure that has always been all-time adds its own `all` view first.
 */
function seriesPeriods(
  series: readonly number[],
  {
    format,
    chart = "bars",
    unit,
  }: {
    format: (value: number) => string;
    chart?: "bars" | "line";
    unit?: (value: number) => React.ReactNode;
  },
): Record<DayPeriod, MetricView> {
  const views = {} as Record<DayPeriod, MetricView>;
  for (const period of DAY_PERIODS) {
    const { current, previous, window } = periodFigures(series, period);
    views[period] = {
      value: format(current),
      unit: unit?.(current),
      hint: previousPeriodHint(period, format(previous)),
      change: { current, previous },
      chart:
        chart === "line" ? (
          <Sparkline values={window} />
        ) : (
          <DayBars values={window} />
        ),
    };
  }
  return views;
}

/** "of 120": a progress tile's unit, the whole its figure is part of (already formatted). */
const ofTotal = (total: string) => t("of {{total}}", { total });

/** "35% of the total": a part's share, for a tile whose chart does not print it. */
const shareOfTotal = (part: number, total: number) =>
  t("{{share}} of the total", { share: numberFormat({ style: "percent" }).format(total > 0 ? part / total : 0) });

export { comparedPeriod, MetricTile, ofTotal, seriesPeriods, shareOfTotal };
