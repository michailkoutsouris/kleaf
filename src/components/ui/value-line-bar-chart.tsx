import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis } from "recharts";
import { useReducedMotion } from "motion/react";

import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Figure } from "@/components/ui/figure";

interface ValueLineBarChartProps {
  data: Array<{ label: string; value: number }>;
  title?: string;
  description?: string;
  /** The average, formatted; when given it is shown under the title and drawn as a dashed line. */
  averageLabel?: string;
  headerAction?: ReactNode;
  formatValue?: (value: number) => string;
  className?: string;
}

/**
 * A bar chart in the dashboard's style (Dashboard.tsx, "Revenue"): one accent
 * series, hairline grid, the average as a quiet dashed line, values in the
 * tooltip. It sits inside a Card the caller provides.
 */
export function ValueLineBarChart({
  data,
  title,
  description,
  averageLabel,
  headerAction,
  formatValue = (v) => String(v),
  className,
}: ValueLineBarChartProps) {
  // Bars draw at once for a person who asked for less motion.
  const animate = !useReducedMotion();
  const chartConfig = {
    value: { label: title ?? t("Value"), color: "hsl(var(--primary))" },
  } satisfies ChartConfig;
  const average = data.length
    ? data.reduce((sum, d) => sum + d.value, 0) / data.length
    : 0;

  return (
    <div className={cn("flex flex-col", className)}>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div className="min-w-0 space-y-1">
          {title ? <CardTitle>{title}</CardTitle> : null}
          {description ? <CardDescription>{description}</CardDescription> : null}
          {averageLabel ? (
            <CardDescription>
              {`${t("Average")}: `}
              <Figure className="text-foreground">{averageLabel}</Figure>
            </CardDescription>
          ) : null}
        </div>
        {headerAction}
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig} className="aspect-auto h-[250px] w-full">
          <BarChart accessibilityLayer data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
            <ChartTooltip
              cursor={{ fill: "hsl(var(--secondary))" }}
              content={<ChartTooltipContent valueFormatter={(v) => formatValue(Number(v))} />}
            />
            {averageLabel ? (
              <ReferenceLine y={average} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />
            ) : null}
            <Bar
              dataKey="value"
              fill="var(--color-value)"
              radius={[3, 3, 0, 0]}
              maxBarSize={48}
              isAnimationActive={animate}
            />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </div>
  );
}
