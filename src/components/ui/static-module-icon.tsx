import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import type { OperationModuleId } from "@/lib/operation-modules";

/**
 * An operation module's Phosphor icon WITHOUT motion, for an empty state's
 * icon (EmptyState sizes it), so it matches the page's sidebar icon.
 */
export function StaticModuleIcon({ module }: { module: OperationModuleId }) {
  const Icon = OPERATION_MODULE_ICONS[module];
  return <Icon aria-hidden />;
}
