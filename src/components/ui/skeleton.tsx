import * as React from "react";

import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* What is loading keeps its shape: a table shows its frame and rows, a
   tile its label and figure, a detail page its heading and sections. A
   spinner is for an action in progress (a button's `loading`), never for
   a page or a list. The sheen is `.kleaf-skeleton` (index.css) and stops
   under reduced motion.

   A skeleton block is decorative; the region that holds it says it is
   loading (`role="status"`), once. */

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden="true" className={cn("kleaf-skeleton", className)} {...props} />;
}

/** The region that announces loading for the skeletons inside it. */
function SkeletonRegion({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div role="status" aria-busy="true" aria-label={t("Loading…")} className={className} {...props}>
      {children}
    </div>
  );
}

const LINE_WIDTHS = ["w-full", "w-2/3", "w-5/6"];

/**
 * A block of a dialog or a panel that is loading: `count` lines of text, or
 * with `controls` rows the height of a field (a list of links, a form part);
 * `columns={2}` lays the lines in two columns on a wide window.
 * It announces itself (it is its own SkeletonRegion).
 */
function LinesSkeleton({
  count = 3,
  controls = false,
  columns = 1,
  className,
}: {
  count?: number;
  controls?: boolean;
  columns?: 1 | 2;
  className?: string;
}) {
  const layout = columns === 2 ? "grid gap-x-8 gap-y-3 xl:grid-cols-2" : controls ? "space-y-2" : "space-y-2.5";
  return (
    <SkeletonRegion className={cn(layout, "py-1", className)}>
      {Array.from({ length: count }, (_, index) => (
        <Skeleton
          key={index}
          className={cn(controls ? "h-[var(--control-h)]" : "h-4", LINE_WIDTHS[index % LINE_WIDTHS.length])}
        />
      ))}
    </SkeletonRegion>
  );
}

// Widths that repeat without looking ruled.
const CELL_WIDTHS = ["w-32", "w-44", "w-28", "w-20", "w-24", "w-16"];

/** A list table that is loading: its frame, a header line and `rows` rows. */
function TableSkeleton({ rows = 8, columns = 5, className }: { rows?: number; columns?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("kleaf-frame overflow-hidden", className)}>
      {Array.from({ length: rows + 1 }, (_, row) => (
        <div
          key={row}
          className={cn("flex h-10 items-center gap-6 border-b border-border px-3 last:border-b-0", row === 0 && "text-muted-foreground")}
        >
          {Array.from({ length: columns }, (_, column) => (
            <Skeleton
              key={column}
              className={cn("h-3", row === 0 ? "w-20" : CELL_WIDTHS[(row + column * 2) % CELL_WIDTHS.length], column === 0 && "shrink-0")}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Metric tiles that are loading: the label, the figure and its line, the chart. */
function MetricTilesSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("kleaf-metric-grid", className)}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="kleaf-frame flex flex-col gap-3 p-4 shadow-xs">
          <Skeleton className="my-1 h-3 w-24" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-3 w-28" />
          </div>
          <Skeleton className="h-10 w-full rounded-md" />
        </div>
      ))}
    </div>
  );
}

/** A list page that is loading: tiles (if it has any), the toolbar's place, the table. */
function PageSkeleton({ metrics = 4, rows = 8, className }: { metrics?: number; rows?: number; className?: string }) {
  return (
    <SkeletonRegion className={cn("flex flex-col gap-4", className)}>
      {metrics > 0 ? <MetricTilesSkeleton count={metrics} /> : null}
      <div aria-hidden="true" className="flex items-center gap-2 pt-1">
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-8 w-20" />
      </div>
      <TableSkeleton rows={rows} />
    </SkeletonRegion>
  );
}

/** A detail page that is loading: the heading with its key facts, then two sections. */
function DetailSkeleton({ className }: { className?: string }) {
  return (
    <SkeletonRegion className={cn("flex flex-col gap-5", className)}>
      <div aria-hidden="true" className="flex items-center gap-4">
        <Skeleton className="size-12 rounded-lg" />
        <div className="space-y-2">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-3 w-36" />
        </div>
      </div>
      <MetricTilesSkeleton count={4} />
      <TableSkeleton rows={4} />
    </SkeletonRegion>
  );
}

/** The dashboard while its first read runs: the heading, the attention card, the tiles, the two charts. */
function DashboardSkeleton() {
  return (
    <SkeletonRegion className="flex flex-col gap-4">
      <div aria-hidden="true" className="flex items-center justify-between gap-4">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-10 w-80" />
      </div>
      <Skeleton className="h-48 rounded-lg" />
      <MetricTilesSkeleton count={4} />
      <div aria-hidden="true" className="grid gap-4 xl:grid-cols-3">
        <Skeleton className="h-80 rounded-lg xl:col-span-2" />
        <Skeleton className="h-80 rounded-lg" />
      </div>
    </SkeletonRegion>
  );
}

export { DashboardSkeleton, DetailSkeleton, LinesSkeleton, MetricTilesSkeleton, PageSkeleton, Skeleton, SkeletonRegion, TableSkeleton };
