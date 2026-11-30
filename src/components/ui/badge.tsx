import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  CircleOff,
  Info,
} from "@/components/ui/phosphor-icons";
import { cn } from "@/lib/utils";

/* ── Universal badge ───────────────────────────────────────────────────
   THE status/label chip: a rounded-md tinted chip whose format is always
   ICON + LABEL. Every variant carries a default icon so existing callers
   get the unified format without changes; pass `icon` for a specific
   glyph (e.g. a module or type icon) or `icon={null}` for icon-less
   content such as numeric count badges. A badge takes colour only for
   status: the variants are the semantic tones, and none is a module's. */

const badgeVariants = cva(
  "inline-flex select-none items-center gap-1 whitespace-nowrap rounded-sm border font-medium transition-colors duration-fast [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // The wash under cobalt text needs the deeper cobalt to keep AA at this size.
        default: "border-transparent bg-accent-soft text-primary-hover",
        secondary: "border-border bg-secondary text-secondary-foreground",
        destructive: "border-destructive/25 bg-destructive/[0.08] text-destructive",
        outline: "border-border bg-card text-foreground",
        success: "border-success/25 bg-success/10 text-success",
        warning: "border-warning/35 bg-warning/12 text-foreground",
      },
      size: {
        default: "px-1.5 py-0.5 text-[0.71875rem] leading-[1.15rem] [&_svg]:size-3",
        /** For a badge sitting INSIDE a heading. Same type as default; the
         *  point is the explicit line-height, because a badge in an <h2>
         *  otherwise inherits the heading's line box and renders ~38px tall.
         *  py-1 gives it a little more body than the bare line box would. */
        sm: "px-1.5 py-1 text-[0.71875rem] leading-[1.3] [&_svg]:size-3",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

type BadgeIcon = React.ComponentType<{ className?: string }>;

/** Per-variant default glyphs so every badge reads icon + label. */
const VARIANT_ICONS: Record<
  NonNullable<VariantProps<typeof badgeVariants>["variant"]>,
  BadgeIcon
> = {
  default: Info,
  secondary: Circle,
  destructive: CircleOff,
  outline: Circle,
  success: CheckCircle2,
  warning: AlertTriangle,
};

interface BadgeProps
  extends
    React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  /** Leading glyph. Omit for the variant's default; `null` renders none
   *  (count badges and other icon-less content). */
  icon?: BadgeIcon | null;
}

const Badge = React.forwardRef<HTMLDivElement, BadgeProps>(
  ({ className, variant, size, icon, children, ...props }, ref) => {
    const IconComponent =
      icon === null ? null : (icon ?? VARIANT_ICONS[variant ?? "default"]);
    return (
      <div
        ref={ref}
        className={cn(badgeVariants({ variant, size }), className)}
        {...props}
      >
        {IconComponent ? <IconComponent aria-hidden="true" /> : null}
        {children}
      </div>
    );
  },
);
Badge.displayName = "Badge";

export { Badge, type BadgeProps };
