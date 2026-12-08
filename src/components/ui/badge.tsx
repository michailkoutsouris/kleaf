import * as React from "react";

import { WarningIcon, CheckCircleIcon, CircleIcon, ProhibitIcon, InfoIcon } from "@/components/ui/phosphor-icons";
import { TONE_TINT, type Tone } from "@/components/ui/tone";
import { cn } from "@/lib/utils";

/* ── Universal badge ───────────────────────────────────────────────────
   THE status/label chip: a 4px tinted chip in a `Tone` (ui/tone.ts, the
   `kleaf-tone-*` classes in index.css) whose format is always ICON + LABEL.
   Every tone carries a default icon; pass `icon` for a specific glyph (e.g. a
   module or type icon) or `icon={null}` for icon-less content such as numeric
   count badges. A badge takes colour only for status, never a module's. */

const BADGE_CLASS =
  "inline-flex select-none items-center gap-1 whitespace-nowrap rounded-sm border border-transparent px-1.5 py-0.5 text-xs font-medium leading-[1.15rem] transition-colors duration-fast ease-kleaf [&_svg]:size-3 [&_svg]:shrink-0";

type BadgeIcon = React.ComponentType<{ className?: string }>;

/** Per-tone default glyphs so every badge reads icon + label. */
const TONE_ICONS: Record<Tone, BadgeIcon> = {
  info: InfoIcon,
  neutral: CircleIcon,
  danger: ProhibitIcon,
  success: CheckCircleIcon,
  warning: WarningIcon,
};

interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  /** What the badge's status means; `info` (the accent) by default. */
  tone?: Tone;
  /** Leading glyph. Omit for the tone's default; `null` renders none
   *  (count badges and other icon-less content). */
  icon?: BadgeIcon | null;
}

const Badge = React.forwardRef<HTMLDivElement, BadgeProps>(
  ({ className, tone = "info", icon, children, ...props }, ref) => {
    const IconComponent = icon === null ? null : (icon ?? TONE_ICONS[tone]);
    return (
      <div ref={ref} className={cn(BADGE_CLASS, TONE_TINT[tone], className)} {...props}>
        {IconComponent ? <IconComponent aria-hidden="true" /> : null}
        {children}
      </div>
    );
  },
);
Badge.displayName = "Badge";

export { Badge, type BadgeProps };
