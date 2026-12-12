// A module page's tabs. The open tab lives in the address (?tab=, useModuleTab),
// the triggers come from MODULES (a desktop-only tab is left out of the dev web
// build), and each panel's value is typed by the module's tab ids, so a renamed
// tab fails tsc instead of showing an empty panel.
import type { ComponentPropsWithoutRef, ComponentType } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { t } from "@/lib/i18n";
import { useModuleTab, type ModuleTabId, type TabbedModuleId } from "@/lib/modules";

type TabsProps = Omit<ComponentPropsWithoutRef<typeof Tabs>, "value" | "defaultValue" | "onValueChange">;

export function ModuleTabs<Id extends TabbedModuleId>({
  module,
  counts,
  label,
  children,
  ...props
}: TabsProps & {
  module: Id;
  /** The count chip beside a tab's label. */
  counts?: Partial<Record<ModuleTabId<Id>, number | string>>;
  /** Names the tab list for assistive technology when the page has more than one. */
  label?: string;
}) {
  const [tab, setTab, tabs] = useModuleTab(module);
  // A vertical list (Settings) truncates long labels, so each row also carries its label as a tooltip.
  const vertical = props.orientation === "vertical";
  return (
    <Tabs value={tab} onValueChange={(next) => setTab(next as ModuleTabId<Id>)} {...props}>
      <TabsList macroKeys aria-label={label}>
        {tabs.map(({ id, label: tabLabel }) => (
          <TabsTrigger key={id} value={id} count={counts?.[id]} title={vertical ? t(tabLabel) : undefined}>
            {t(tabLabel)}
          </TabsTrigger>
        ))}
      </TabsList>
      {children}
    </Tabs>
  );
}

/** The module's tab panel: TabsContent with `value` typed by the module's tab ids. Call it once at module level. */
export const moduleTabPanel = <Id extends TabbedModuleId>(_module: Id) =>
  TabsContent as ComponentType<Omit<ComponentPropsWithoutRef<typeof TabsContent>, "value"> & { value: ModuleTabId<Id> }>;
