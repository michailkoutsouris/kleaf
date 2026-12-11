import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, XAxis, YAxis } from "recharts";
import { useReducedMotion } from "motion/react";

import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LabelValue } from "@/components/ui/label-value";
import {
  CHART_COLOR,
  CHART_HEIGHT,
  type ChartConfig,
  ChartContainer,
  type ChartSize,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Figure } from "@/components/ui/figure";

interface ValueLineBarChartProps {
  data: Array<{ label: string; value: number }>;
  title?: string;
  /** The series' name in the tooltip, when it is not the title (a "Sales Trend" chart of revenue). */
  valueLabel?: string;
  description?: string;
  /** Show the average under the title (as `formatValue` writes it) and draw it as a dashed line. */
  average?: boolean;
  headerAction?: ReactNode;
  formatValue?: (value: number) => string;
  /** When given, a value axis on the left with these ticks (see `compactTick`). */
  formatAxis?: (value: number) => string;
  /** The label under each bar, shortened (a weekday to three letters). */
  formatLabel?: (label: string) => string;
  /** Neutral bars, with the accent only on the highest. */
  highlightMax?: boolean;
  /** Shown in place of the chart when no bar has a value above zero. */
  empty?: ReactNode;
  size?: ChartSize;
  className?: string;
}

/**
 * THE bar chart: one accent series, hairline grid, the average as a quiet
 * dashed line, values in the tooltip, bars drawn at once under reduced motion.
 * It brings its own card header and sits inside a Card the caller provides.
 */
export function ValueLineBarChart({
  data,
  title,
  valueLabel = title,
  description,
  average: showAverage = false,
  headerAction,
  formatValue = (v) => String(v),
  formatAxis,
  formatLabel,
  highlightMax = false,
  empty,
  size = "compact",
  className,
}: ValueLineBarChartProps) {
  const animate = !useReducedMotion();
  const chartConfig = {
    value: { label: valueLabel ?? t("Value"), color: CHART_COLOR.accent },
  } satisfies ChartConfig;
  const hasData = data.some((d) => d.value > 0);
  const average = data.length ? data.reduce((sum, d) => sum + d.value, 0) / data.length : 0;
  const max = Math.max(0, ...data.map((d) => d.value));
  const showChart = hasData || empty === undefined;
  const averageShown = showChart && showAverage && data.length > 0;

  return (
    <div className={cn("flex flex-col", className)}>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div className="min-w-0 space-y-1">
          {title ? <CardTitle>{title}</CardTitle> : null}
          {description ? <CardDescription>{description}</CardDescription> : null}
          {averageShown ? (
            <CardDescription>
              <LabelValue label={t("Average")}>
                <Figure className="text-foreground">{formatValue(average)}</Figure>
              </LabelValue>
            </CardDescription>
          ) : null}
        </div>
        {headerAction}
      </CardHeader>
      <CardContent>
        {showChart ? (
          <ChartContainer config={chartConfig} className={cn("aspect-auto w-full", CHART_HEIGHT[size])}>
            <BarChart accessibilityLayer data={data} margin={{ top: 8, right: 8, left: formatAxis ? 0 : 8, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={CHART_COLOR.grid} />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={16}
                tickFormatter={formatLabel}
              />
              {formatAxis ? (
                <YAxis tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => formatAxis(v)} />
              ) : null}
              <ChartTooltip
                cursor={{ fill: CHART_COLOR.cursor }}
                content={<ChartTooltipContent valueFormatter={(v) => formatValue(Number(v))} />}
              />
              {averageShown ? (
                <ReferenceLine y={average} stroke={CHART_COLOR.average} strokeDasharray="4 4" />
              ) : null}
              <Bar
                dataKey="value"
                fill="var(--color-value)"
                radius={[3, 3, 0, 0]}
                maxBarSize={48}
                isAnimationActive={animate}
              >
                {highlightMax
                  ? data.map((d, i) => (
                      <Cell key={i} fill={d.value === max ? "var(--color-value)" : CHART_COLOR.muted} />
                    ))
                  : null}
              </Bar>
            </BarChart>
          </ChartContainer>
        ) : (
          empty
        )}
      </CardContent>
    </div>
  );
}
