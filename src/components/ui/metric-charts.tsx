import * as React from "react";

import { Check } from "@/components/ui/phosphor-icons";
import { cn } from "@/lib/utils";

/* ── Metric tile charts ────────────────────────────────────────────────
   The small pictures on the right of a MetricTile (ui/metric-tile.tsx).
   Plain SVG and boxes: no chart library for a 40px picture. Each one is
   decorative (aria-hidden): the tile's figure and its context line say what
   it shows. The accent draws the data; a status colour only where the
   picture is about that status (overdue red, done green, low amber). An
   empty or all-zero series still draws its frame (a flat line, stubs, empty
   rings), so a quiet day looks like a quiet day and not like a fault.
   Nothing animates, so there is nothing for reduced motion to stop. */

export type MetricTone = "accent" | "success" | "warning" | "danger" | "muted";

const TONE_COLOR: Record<MetricTone, string> = {
  accent: "hsl(var(--primary))",
  success: "hsl(var(--success))",
  warning: "hsl(var(--warning))",
  danger: "hsl(var(--destructive))",
  muted: "hsl(var(--muted-foreground) / 0.45)",
};

// The empty part of a ring, a bar or a grid.
const TRACK = "hsl(var(--border-strong) / 0.7)";

// Charts that do not fill the width sit at the tile's edge beside the figure, and under it at its start.
const Frame = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <div aria-hidden="true" className={cn("h-10 w-full", className)} style={{ justifyContent: "var(--metric-chart-justify, flex-end)" }}>
    {children}
  </div>
);

/** A trend line with a soft area under it: money or a level over time. */
function Sparkline({ values, tone = "accent", className }: { values: readonly number[]; tone?: MetricTone; className?: string }) {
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
function DayBars({ values, tone = "accent", current = values.length - 1, className }: { values: readonly number[]; tone?: MetricTone; current?: number; className?: string }) {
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
              ? { backgroundColor: TONE_COLOR.success, color: "hsl(var(--card))" }
              : { boxShadow: `inset 0 0 0 1.5px ${done === null ? "hsl(var(--border))" : TRACK}` }
          }
        >
          {done ? <Check weight="bold" className="size-[60%]" /> : null}
        </span>
      ))}
    </Frame>
  );
}

/** Dots for a count out of a small whole (vehicles out of the fleet). Over `max` dots, each dot stands for a share; an empty whole draws none. */
function DotGrid({ filled, total, tone = "accent", max = 24, className }: { filled: number; total: number; tone?: MetricTone; max?: number; className?: string }) {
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

/** A ring filled to a ratio (0 to 1): a rate or a share of a whole. */
function ProgressRing({ value, tone = "accent", className }: { value: number; tone?: MetricTone; className?: string }) {
  const ratio = Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
  const circumference = 2 * Math.PI * 15;
  return (
    <Frame className={cn("flex", className)}>
      <svg viewBox="0 0 40 40" className="size-10 -rotate-90">
        <circle cx="20" cy="20" r="15" fill="none" stroke={TRACK} strokeWidth="5" />
        {ratio > 0 ? (
          <circle
            cx="20"
            cy="20"
            r="15"
            fill="none"
            stroke={TONE_COLOR[tone]}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={`${ratio * circumference} ${circumference}`}
          />
        ) : null}
      </svg>
    </Frame>
  );
}

/** A bar split into shares of a whole (open, overdue, paid). Zero shares take no room. */
function ShareBar({ segments, className }: { segments: ReadonlyArray<{ value: number; tone: MetricTone }>; className?: string }) {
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

export { DayBars, DayChecks, DotGrid, ProgressRing, ShareBar, Sparkline };
