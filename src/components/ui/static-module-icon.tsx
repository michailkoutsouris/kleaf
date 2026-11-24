import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import type { OperationModuleId } from "@/lib/operation-modules";
import { cn } from "@/lib/utils";

interface StaticModuleIconProps {
  /** Which operation module's icon to render. */
  module: OperationModuleId;
  className?: string;
}

/**
 * Renders an operation module's Phosphor icon WITHOUT motion. Used for
 * empty/zero-state placeholders so they match each page's sidebar and
 * Operations-card icon.
 *
 * Colour follows the surrounding `currentColor` (wrap in `text-muted-foreground`
 * like other empty-state icons). Defaults to h-12 w-12 — pass `className` to
 * override size/opacity.
 */
export function StaticModuleIcon({ module, className }: StaticModuleIconProps) {
  const Icon = OPERATION_MODULE_ICONS[module];
  return <Icon aria-hidden className={cn("h-12 w-12 shrink-0", className)} />;
}
