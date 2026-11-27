import * as React from "react";
import type { LucideIcon } from "@/components/ui/phosphor-icons";

import { Card, CardContent } from "@/components/ui/card";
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
    <Card className={cn("relative overflow-hidden", className)}>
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
      <CardContent className="relative z-10 flex flex-col gap-1.5 p-4">
        <div className="flex items-center justify-between gap-3">
          {/* A label, not a heading: tiles sit under the page title and would skip a level. */}
          <p className="text-[0.8125rem] font-medium text-muted-foreground">{title}</p>
          {Icon ? (
            <div className={cn("text-[rgb(var(--korvin-page-accent-rgb))]", iconContainerClassName)}>
              <Icon className="h-4 w-4" />
            </div>
          ) : null}
        </div>
        <p className="text-[1.375rem] font-semibold leading-7 tracking-[-0.02em]">{value}</p>
      </CardContent>
    </Card>
  );
};

export { MetricTile };
