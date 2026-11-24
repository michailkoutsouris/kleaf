import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const glassSurfaceVariants = cva(
  "relative text-foreground rounded-lg border border-border bg-card shadow-xs",
  {
    variants: {
      level: {
        1: "bg-card",
        2: "bg-card shadow-sm",
        3: "bg-card shadow-md",
      },
      padding: {
        none: "",
        sm: "p-3",
        md: "p-4",
        lg: "p-5",
      },
      interactive: {
        true: "transition-colors hover:border-border-strong hover:bg-secondary/35",
        false: "",
      },
    },
    defaultVariants: {
      level: 1,
      padding: "md",
      interactive: false,
    },
  },
);

type GlassSurfaceProps = React.HTMLAttributes<HTMLDivElement> &
  VariantProps<typeof glassSurfaceVariants>;

const GlassSurface = React.forwardRef<HTMLDivElement, GlassSurfaceProps>(
  ({ className, level, padding, interactive, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        glassSurfaceVariants({ level, padding, interactive }),
        className,
      )}
      {...props}
    />
  ),
);
GlassSurface.displayName = "GlassSurface";

const GlassCard = GlassSurface;

interface PageHeaderProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "title"
> {
  kicker?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}

export const PageHeader = ({
  kicker,
  title,
  description,
  actions,
  className,
  ...props
}: PageHeaderProps) => {
  return (
    <GlassSurface
      level={1}
      padding="none"
      className={cn(
        "flex flex-col gap-4 section-change section-bottom-header bg-transparent border-transparent lg:flex-row lg:items-start lg:justify-between shadow-none",
        className,
      )}
      {...props}
    >
      <div className="space-y-2">
        {/* {kicker ? <p className="korvin-kicker">{kicker}</p> : null} */}
        <h1 className="korvin-header-title">{title}</h1>
        {description ? (
          <p className="text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:justify-end">
          {actions}
        </div>
      ) : null}
    </GlassSurface>
  );
};

type StackProps = React.HTMLAttributes<HTMLDivElement> & {
  gap?: "sm" | "md" | "lg";
};

const gapMap: Record<NonNullable<StackProps["gap"]>, string> = {
  sm: "gap-3",
  md: "gap-4",
  lg: "gap-6",
};

const Stack = ({ className, gap = "md", ...props }: StackProps) => (
  <div className={cn("flex flex-col", gapMap[gap], className)} {...props} />
);

type GridProps = React.HTMLAttributes<HTMLDivElement> & {
  cols?: "2" | "3" | "4";
};

const colsMap: Record<NonNullable<GridProps["cols"]>, string> = {
  2: "md:grid-cols-2",
  3: "md:grid-cols-2 xl:grid-cols-3",
  4: "md:grid-cols-2 xl:grid-cols-4",
};

const Grid = ({ className, cols = "2", ...props }: GridProps) => (
  <div className={cn("grid gap-4", colsMap[cols], className)} {...props} />
);
