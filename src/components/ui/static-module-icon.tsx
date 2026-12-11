import { MODULES, type ModuleId } from "@/lib/modules";

/**
 * A module's Phosphor icon WITHOUT motion, for an empty state's
 * icon (EmptyState sizes it), so it matches the page's sidebar icon.
 */
export function StaticModuleIcon({ module }: { module: ModuleId }) {
  const Icon = MODULES[module].icon;
  return <Icon aria-hidden />;
}
