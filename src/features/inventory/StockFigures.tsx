import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Figure } from "@/components/ui/figure";

export type StockFigure = {
  label: string;
  value: ReactNode;
  /** Colour says a status only: a level below zero, a count that came up short. */
  tone?: "danger";
};

/**
 * The figures a stock dialog works from (recorded, new, variance): each a
 * label over its value, side by side in one hairline frame.
 */
export function StockFigures({ items, className }: { items: StockFigure[]; className?: string }) {
  return (
    <dl className={cn("grid auto-cols-fr grid-flow-col divide-x divide-border rounded-md border-hairline border-border", className)}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0 px-3 py-2.5">
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className="truncate text-base font-medium text-foreground">
            <Figure negative={item.tone === "danger"}>{item.value}</Figure>
          </dd>
        </div>
      ))}
    </dl>
  );
}
