import * as React from "react";
import type { LucideIcon } from "@/components/ui/phosphor-icons";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

type MetricTileProps = {
  title: string;
  value: React.ReactNode;
  /** The figure is still loading: its place holds a skeleton, the label stays. */
  loading?: boolean;
  /** One quiet line under the figure that puts it in context (yesterday's figure under today's). */
  hint?: React.ReactNode;
  icon?: LucideIcon;
  className?: string;
};

const MetricTile = ({
  title,
  value,
  loading = false,
  hint,
  icon: Icon,
  className,
}: MetricTileProps) => {
  return (
    <Card className={className}>
      <CardContent className="flex flex-col gap-1.5 p-4">
        <div className="flex items-center justify-between gap-3">
          {/* A label, not a heading: tiles sit under the page title and would skip a level. */}
          <p className="text-[0.8125rem] font-medium text-muted-foreground">{title}</p>
          {Icon ? (
            // Neutral, like every resting icon: a tile's colour would be a module's.
            <Icon aria-hidden className="h-4 w-4 text-muted-foreground" />
          ) : null}
        </div>
        {loading ? (
          <Skeleton className="my-1 h-5 w-20" />
        ) : (
          <p className="text-[1.375rem] font-semibold leading-7 tracking-[-0.02em]">{value}</p>
        )}
        {hint && !loading ? <p className="truncate text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
};

export { MetricTile };
