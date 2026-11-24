import * as React from "react";
import { SpinnerGapIcon } from "@phosphor-icons/react/dist/csr/SpinnerGap";

import { cn } from "@/lib/utils";

type LoadingSpinnerProps = React.HTMLAttributes<HTMLSpanElement>;

const removeLegacySpinClass = (className?: string) =>
  className
    ?.split(/\s+/)
    .filter((classToken) => classToken && classToken !== "animate-spin")
    .join(" ");

/**
 * Canonical loading indicator used by full-page, content, and inline loaders.
 *
 * The glyph spins itself (only when the OS allows motion), so a legacy
 * `animate-spin` on the wrapper is stripped to avoid a double-speed spin.
 */
const LoadingSpinner = React.forwardRef<HTMLSpanElement, LoadingSpinnerProps>(
  ({ className, ...props }, ref) => (
    <span
      ref={ref}
      data-loading-spinner
      aria-hidden={props["aria-label"] ? undefined : true}
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center text-current",
        removeLegacySpinClass(className),
      )}
      {...props}
    >
      <SpinnerGapIcon className="size-full motion-safe:animate-spin" />
    </span>
  ),
);

LoadingSpinner.displayName = "LoadingSpinner";

export { LoadingSpinner };
export type { LoadingSpinnerProps };
