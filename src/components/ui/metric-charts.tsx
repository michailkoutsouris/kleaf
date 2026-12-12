import * as React from "react";

import { CheckIcon } from "@/components/ui/phosphor-icons";
import type { Tone } from "@/components/ui/tone";
import { numberFormat } from "@/lib/formats";
import type { Vocabulary } from "@/lib/vocabulary";
import { cn } from "@/lib/utils";
import { Figure } from "@/components/ui/figure";

/* The pictures of a MetricTile (ui/metric-tile.tsx), one or more per tile
   variant: Sparkline and DayBars (standard, hero), DayChecks and DotGrid
   (standard), Meter (progress), Breakdown (breakdown), CompareBars
   (compare). Plain SVG and boxes: no chart library for a 40px picture. Each
   one is decorative (aria-hidden): the tile's figure and its context line
   say what it shows; a Breakdown's legend is text and is read. The accent draws the data; a status colour only where the
   picture is about that status (overdue red, done green, low amber). An
   empty or all-zero series still draws its frame (a flat line, stubs, empty
   rings), so a quiet day looks like a quiet day and not like a fault.
   Nothing animates, so there is nothing for reduced motion to stop. */

/** A status tone (ui/tone.ts; `info` is the accent that draws the data), or `soft`: a second part of a breakdown beside the accent one, before the grey rest. */
type ChartTone = Tone | "soft";

const TONE_COLOR: Record<ChartTone, string> = {
  info: "hsl(var(--primary))",
  soft: "hsl(var(--primary) / 0.45)",
  success: "hsl(var(--success-solid))",
  warning: "hsl(var(--warning-solid))",
  danger: "hsl(var(--destructive))",
  neutral: "hsl(var(--muted-foreground) / 0.45)",
};

// The empty part of a ring, a bar or a grid.
const TRACK = "hsl(var(--border-strong) / 0.7)";

// Charts that do not fill the width sit at the tile's edge beside the figure, and under it at its start.
// The height is the tile's (--metric-chart-h): a hero draws taller.
const Frame = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <div aria-hidden="true" className={cn("h-[var(--metric-chart-h,2.5rem)] w-full", className)} style={{ justifyContent: "var(--metric-chart-justify, flex-end)" }}>
    {children}
  </div>
);

/** A trend line with a soft area under it: money or a level over time. */
function Sparkline({ values, tone = "info", className }: { values: readonly number[]; tone?: ChartTone; className?: string }) {
  const gradientId = `metric-area-${React.useId().replace(/:/g, "")}`;
  const flat = values.every((value) => value === values[0]) || values.length < 2;
  const min = Math.min(0, ...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  // A 100×40 box stretched to the frame; the stroke keeps its width (non-scaling-stroke).
  const points = (values.length < 2 ? [values[0] ?? 0, values[0] ?? 0] : values).map((value, index, all) => [
    (index / (all.length - 1)) * 100,
    flat ? (max > 0 ? 20 : 38) : 38 - ((value - min) / span) * 34,
  ]);
  const line = points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  const color = flat && max <= 0 ? TRACK : TONE_COLOR[tone];
  return (
    <Frame className={className}>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="size-full overflow-visible">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {flat && max <= 0 ? null : <path d={`${line} L100,40 L0,40 Z`} fill={`url(#${gradientId})`} />}
        <path d={line} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
    </Frame>
  );
}

/**
 * One bar per day: counts over time. Today's bar (the last, or `current` for
 * a series that looks ahead) is full accent, the other days lighter. A bar is
 * at most 16px wide, so a short series stays bars, not one block.
 */
function DayBars({ values, tone = "info", current = values.length - 1, className }: { values: readonly number[]; tone?: ChartTone; current?: number; className?: string }) {
  const max = Math.max(0, ...values);
  return (
    <Frame className={cn("flex items-end", values.length > 14 ? "gap-px" : "gap-[3px]", className)}>
      {values.map((value, index) => {
        const last = index === current;
        return (
          <span
            key={index}
            className="min-w-0 max-w-4 flex-1 rounded-[2px]"
            style={{
              height: value > 0 && max > 0 ? `${Math.max(12, (value / max) * 100)}%` : "2px",
              backgroundColor: value > 0 ? TONE_COLOR[tone] : TRACK,
              opacity: value > 0 && !last ? 0.45 : 1,
            }}
          />
        );
      })}
    </Frame>
  );
}

/** A ring per day, checked when it was done: a daily routine (the register closed). `null` is a day with nothing due. */
function DayChecks({ days, className }: { days: ReadonlyArray<boolean | null>; className?: string }) {
  return (
    <Frame className={cn("flex items-center gap-1", className)}>
      {days.map((done, index) => (
        <span
          key={index}
          className="flex aspect-square min-w-0 max-w-5 flex-1 items-center justify-center rounded-full"
          style={
            done
              ? { backgroundColor: TONE_COLOR.success, color: "hsl(var(--accent-foreground))" }
              : { boxShadow: `inset 0 0 0 1.5px ${done === null ? "hsl(var(--border))" : TRACK}` }
          }
        >
          {done ? <CheckIcon weight="bold" className="size-[60%]" /> : null}
        </span>
      ))}
    </Frame>
  );
}

/** Dots for a count out of a small whole (vehicles out of the fleet). Over `max` dots, each dot stands for a share; an empty whole draws none. */
function DotGrid({ filled, total, tone = "info", max = 24, className }: { filled: number; total: number; tone?: ChartTone; max?: number; className?: string }) {
  const dots = Math.min(Math.max(total, 0), max);
  const lit = total > 0 ? Math.round((Math.min(filled, total) / total) * dots) : 0;
  return (
    <Frame className={cn("flex items-center", className)}>
      {/* One line of dots for a handful, up to three lines for more. */}
      <div className="grid grid-flow-col gap-[3px]" style={{ gridTemplateRows: `repeat(${dots <= 8 ? 1 : dots <= 16 ? 2 : 3}, auto)` }}>
        {Array.from({ length: dots }, (_, index) => (
          <span
            key={index}
            className="size-2 rounded-full"
            style={{ backgroundColor: index < lit ? TONE_COLOR[tone] : TRACK }}
          />
        ))}
      </div>
    </Frame>
  );
}

/** A progress tile's meter: a bar filled to `part` of `total`, its share printed at the end. */
function Meter({ part, total, tone = "info", className }: { part: number; total: number; tone?: ChartTone; className?: string }) {
  const ratio = total > 0 && Number.isFinite(part) ? Math.min(Math.max(part / total, 0), 1) : 0;
  return (
    // Not a Frame: the printed share is read with the tile (its detail), only the bar is hidden.
    <div className={cn("flex w-full items-center gap-3", className)}>
      <div aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: TRACK }}>
        {ratio > 0 ? (
          <div className="h-full rounded-full" style={{ width: `${ratio * 100}%`, backgroundColor: TONE_COLOR[tone] }} />
        ) : null}
      </div>
      <span className="font-mono text-xs font-medium tabular-nums text-foreground">
        {numberFormat({ style: "percent", maximumFractionDigits: 0 }).format(ratio)}
      </span>
    </div>
  );
}

/** A compare tile's two bars, each after its span's name: this span (accent) over the one before it (grey), on one scale. */
function CompareBars({
  current,
  previous,
  labels,
  className,
}: {
  current: number;
  previous: number;
  labels: readonly [React.ReactNode, React.ReactNode];
  className?: string;
}) {
  const max = Math.max(current, previous, 0);
  const bar = (label: React.ReactNode, value: number, color: string) => (
    <>
      <span className="truncate text-xs leading-4 text-muted-foreground">{label}</span>
      <div className="h-2 min-w-0">
        <div
          className="h-full rounded-full"
          style={{ width: value > 0 && max > 0 ? `${Math.max(2, (value / max) * 100)}%` : "2px", backgroundColor: value > 0 ? color : TRACK }}
        />
      </div>
    </>
  );
  return (
    <Frame className={cn("grid h-auto grid-cols-[minmax(0,max-content)_minmax(0,1fr)] items-center gap-x-2 gap-y-1", className)}>
      {bar(labels[0], current, TONE_COLOR.info)}
      {bar(labels[1], previous, TONE_COLOR.neutral)}
    </Frame>
  );
}

/** A bar split into shares of a whole (open, overdue, paid). Zero shares take no room. */
function ShareBar({ segments, className }: { segments: ReadonlyArray<{ value: number; tone: ChartTone }>; className?: string }) {
  const total = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0);
  return (
    <Frame className={cn("flex items-center", className)}>
      <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full" style={total > 0 ? undefined : { backgroundColor: TRACK }}>
        {total > 0
          ? segments
              .filter((segment) => segment.value > 0)
              .map((segment, index) => (
                <span
                  key={index}
                  className="h-full"
                  style={{ flexGrow: segment.value, flexBasis: 0, backgroundColor: TONE_COLOR[segment.tone] }}
                />
              ))
          : null}
      </div>
    </Frame>
  );
}

/**
 * A breakdown tile's picture: the split bar and, under it, a legend that
 * names each part with its figure. The legend is text a screen reader reads
 * (the bar stays decorative); a part with nothing still has its line.
 */
// A value with no tone of its own takes the accent, then the soft accent, then grey.
const UNTONED: readonly ChartTone[] = ["info", "soft"];

function Breakdown<T extends string>({
  vocabulary,
  counts,
  format,
  values = vocabulary.values,
  className,
}: {
  /** What the parts are: labels and tones come from the enum's one vocabulary, never retyped per tile. */
  vocabulary: Vocabulary<T>;
  counts: Partial<Record<NoInfer<T>, number>>;
  /** A part's figure as the tile shows it (a count, an amount). */
  format: (count: number) => React.ReactNode;
  /** The parts shown, in order; every value of the vocabulary by default. */
  values?: readonly NoInfer<T>[];
  className?: string;
}) {
  const segments = values.map((value, index) => ({
    key: value,
    value: counts[value] ?? 0,
    tone: vocabulary.tone(value) ?? UNTONED[index] ?? "neutral",
  }));
  return (
    <div className={cn("flex flex-col gap-2.5", className)}>
      <ShareBar segments={segments} className="h-2" />
      <ul className="kleaf-metric-legend">
        {segments.map((segment) => (
          <li key={segment.key}>
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: TONE_COLOR[segment.tone] }} />
            <span className="truncate text-muted-foreground">{vocabulary.label(segment.key)}</span>
            <Figure>{format(segment.value)}</Figure>
          </li>
        ))}
      </ul>
    </div>
  );
}

export { Breakdown, CompareBars, DayBars, DayChecks, DotGrid, Meter, Sparkline };
