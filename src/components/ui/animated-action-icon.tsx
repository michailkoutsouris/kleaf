import type { ElementType } from "react";

import { cn } from "@/lib/utils";

interface AnimatedActionIconProps {
  className?: string;
}

/**
 * The add-action button icon (top-right of every page / sidecar quick-adds): a
 * plain "+" that pops in on mount and does a quarter-turn on the enclosing
 * interactive element's hover — the motion lives in `.korvin-animated-plus*`
 * (index.css), so every add button reads as one simple, consistent plus.
 * Colour follows `currentColor`.
 */
const AnimatedAddIcon = ({ className }: AnimatedActionIconProps) => (
  <span
    aria-hidden="true"
    className={cn(
      "korvin-animated-plus pointer-events-none inline-flex h-4 w-4 items-center justify-center text-current",
      className,
    )}
  >
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      className="korvin-animated-plus-mark h-full w-full"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  </span>
);

interface AnimatedIconProps {
  /** A Phosphor icon (from `@/components/ui/phosphor-icons`). */
  icon: ElementType;
  className?: string;
}

/**
 * A Phosphor icon that plays a short CSS motion when its enclosing button,
 * link, menu item or `[data-icon-target]` surface is hovered — the motion lives
 * in `.korvin-animated-icon` (index.css) and is off under reduced motion.
 * Used for sidebar, module, command-palette, menu and sidecar icons.
 */
const AnimatedIcon = ({ icon: Icon, className }: AnimatedIconProps) => (
  <Icon aria-hidden className={cn("korvin-animated-icon shrink-0", className)} />
);

export { AnimatedAddIcon, AnimatedIcon };
