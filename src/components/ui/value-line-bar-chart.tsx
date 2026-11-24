"use client";

import { Bar, BarChart, Cell, XAxis, ReferenceLine } from "recharts";
import React from "react";
import { AnimatePresence } from "framer-motion";
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { type ChartConfig, ChartContainer } from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import { useMotionValueEvent, useSpring } from "framer-motion";
import { t } from "@/lib/i18n";

const CHART_MARGIN = 35;
const REFERENCE_LABEL_HEIGHT = 18;
const REFERENCE_LABEL_TOP_PADDING = 2;

interface ValueLineBarChartProps {
  data: Array<{ label: string; value: number }>;
  title?: string;
  description?: string;
  totalLabel?: string;
  averageLabel?: string;
  headerAction?: React.ReactNode;
  formatValue?: (value: number) => string;
  className?: string;
  /** Notifies the parent when a bar is hovered (null on leave). */
  onActiveChange?: (entry: { label: string; value: number } | null) => void;
}

const chartConfig = {
  value: {
    label: "Value",
    color: "hsl(var(--secondary-foreground))",
  },
} satisfies ChartConfig;

export function ValueLineBarChart({
  data,
  title,
  description,
  totalLabel,
  averageLabel,
  headerAction,
  formatValue = (v) => String(v),
  className,
  onActiveChange,
}: ValueLineBarChartProps) {
  const [activeIndex, setActiveIndex] = React.useState<number | undefined>(
    undefined
  );

  const maxValueIndex = React.useMemo(() => {
    if (activeIndex !== undefined) {
      return { index: activeIndex, value: data[activeIndex].value };
    }
    return data.reduce(
      (max, d, index) => {
        return d.value > max.value ? { index, value: d.value } : max;
      },
      { index: 0, value: 0 }
    );
  }, [activeIndex, data]);

  const maxValueIndexSpring = useSpring(maxValueIndex.value, {
    stiffness: 100,
    damping: 20,
  });

  const [springyValue, setSpringyValue] = React.useState(maxValueIndex.value);

  useMotionValueEvent(maxValueIndexSpring, "change", (latest) => {
    setSpringyValue(Number(latest.toFixed(0)));
  });

  React.useEffect(() => {
    maxValueIndexSpring.set(maxValueIndex.value);
  }, [maxValueIndex.value, maxValueIndexSpring]);

  return (
    <div className={cn("flex flex-col", className)}>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid">
          {title && <CardTitle>{title}</CardTitle>}
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {headerAction ?? (totalLabel ? (
          <span className="shrink-0 font-mono text-2xl font-semibold tabular-nums tracking-tighter text-foreground">
            {totalLabel}
          </span>
        ) : null)}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        <AnimatePresence mode="wait">
          <ChartContainer config={chartConfig} className="aspect-auto h-[250px] w-full">
            <BarChart
              accessibilityLayer
              data={data}
              onMouseLeave={() => {
                setActiveIndex(undefined);
                onActiveChange?.(null);
              }}
              margin={{
                left: CHART_MARGIN,
              }}
            >
              <XAxis
                dataKey="label"
                tickLine={false}
                tickMargin={10}
                axisLine={false}
              />
              <Bar dataKey="value" fill="var(--color-value)" radius={4}>
                {data.map((_, index) => (
                  <Cell
                    className="duration-200"
                    opacity={index === maxValueIndex.index ? 1 : 0.2}
                    key={index}
                    onMouseEnter={() => {
                      setActiveIndex(index);
                      onActiveChange?.(data[index]);
                    }}
                  />
                ))}
              </Bar>
              <ReferenceLine
                opacity={0.4}
                y={springyValue}
                stroke="hsl(var(--secondary-foreground))"
                strokeWidth={1}
                strokeDasharray="3 3"
                label={<CustomReferenceLabel value={formatValue(maxValueIndex.value)} />}
              />
            </BarChart>
          </ChartContainer>
        </AnimatePresence>

        {averageLabel && (
          <p className="mt-3 text-center text-sm text-muted-foreground">
            <span>{`${t("Average")}: `}</span>
            <span className="font-mono font-medium tabular-nums text-foreground">
              {averageLabel}
            </span>
          </p>
        )}
      </CardContent>
    </div>
  );
}

interface CustomReferenceLabelProps {
  viewBox?: {
    x?: number;
    y?: number;
  };
  value: string;
}

const CustomReferenceLabel: React.FC<CustomReferenceLabelProps> = (props) => {
  const { viewBox, value } = props;
  const x = viewBox?.x ?? 0;
  const y = viewBox?.y ?? 0;
  const labelY = Math.max(
    y - REFERENCE_LABEL_HEIGHT / 2,
    REFERENCE_LABEL_TOP_PADDING
  );

  const width = React.useMemo(() => {
    const characterWidth = 8;
    const padding = 10;
    return value.toString().length * characterWidth + padding;
  }, [value]);

  return (
    <>
      <rect
        x={x - CHART_MARGIN}
        y={labelY}
        width={width}
        height={REFERENCE_LABEL_HEIGHT}
        fill="hsl(var(--secondary-foreground))"
        rx={4}
      />
      <text
        fontWeight={600}
        x={x - CHART_MARGIN + 6}
        y={labelY + 13}
        fill="hsl(var(--primary-foreground))"
      >
        {value}
      </text>
    </>
  );
};
