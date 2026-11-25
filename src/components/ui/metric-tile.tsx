import * as React from "react";
import type { LucideIcon } from "@/components/ui/phosphor-icons";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type MetricTileProps = {
  title: string;
  value: React.ReactNode;
  icon?: LucideIcon;
  className?: string;
  iconContainerClassName?: string;
  showDecorativePattern?: boolean;
};

const MetricTile = ({
  title,
  value,
  icon: Icon,
  className,
  iconContainerClassName,
  showDecorativePattern = false,
}: MetricTileProps) => {
  return (
    <Card
      className={cn(
        "relative overflow-hidden border-0 bg-[linear-gradient(135deg,hsl(var(--secondary)_/_0.9)_0%,hsl(var(--card)_/_0.98)_52%,rgb(var(--korvin-page-accent-rgb)_/_0.18)_100%)] dark:bg-[linear-gradient(135deg,hsl(0_0%_17%_/_0.94)_0%,hsl(0_0%_8%_/_0.98)_52%,rgb(var(--korvin-page-accent-rgb)_/_0.22)_100%)]",
        className,
      )}
    >
      {showDecorativePattern && Icon ? (
        <div
          aria-hidden
          className="pointer-events-none absolute -right-2 -bottom-1 z-0 text-foreground/[0.04]"
          style={{ perspective: "400px" }}
        >
          <Icon
            className="h-24 w-24"
            strokeWidth={0.8}
            style={{
              transform: "rotateX(12deg) rotateY(-20deg) rotateZ(8deg)",
              maskImage: "linear-gradient(135deg, transparent 5%, black 55%)",
              WebkitMaskImage:
                "linear-gradient(135deg, transparent 5%, black 55%)",
            }}
          />
        </div>
      ) : null}
      <CardHeader className="relative z-10 flex flex-row items-start justify-between gap-3 pb-2">
        <p className="text-2xl font-semibold tracking-[-0.02em]">{value}</p>
        {Icon ? (
          <div
            className={cn(
              "rounded-md border border-[rgb(var(--korvin-page-accent-rgb)_/_0.2)] bg-[rgb(var(--korvin-page-accent-rgb)_/_0.1)] p-1.5 text-[rgb(var(--korvin-page-accent-rgb))]",
              iconContainerClassName,
            )}
          >
            <Icon className="h-4 w-4" />
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="relative z-10">
        {/* A label, not a heading: tiles sit under the page title and would skip a level. */}
        <p className="font-heading text-xs font-medium tracking-[-0.01em] text-muted-foreground">{title}</p>
      </CardContent>
    </Card>
  );
};

export { MetricTile };
