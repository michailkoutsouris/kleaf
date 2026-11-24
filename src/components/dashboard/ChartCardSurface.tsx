import type { ComponentPropsWithoutRef } from "react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type ChartCardSurfaceProps = ComponentPropsWithoutRef<typeof Card>;

export const ChartCardSurface = ({
  className,
  children,
  ...props
}: ChartCardSurfaceProps) => {
  return (
    <Card
      className={cn(
        "relative isolate overflow-hidden contain-paint",
        className,
      )}
      {...props}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-px rounded-[calc(var(--radius)-1px)]"
      >
        <div className="absolute inset-0 opacity-[0.5] [background-image:radial-gradient(circle_at_center,hsl(var(--border))_1px,transparent_1.2px)] [background-size:16px_16px]" />
      </div>
      <div className="relative z-10">{children}</div>
    </Card>
  );
};
