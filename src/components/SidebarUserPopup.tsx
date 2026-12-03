import { NavLink } from "react-router-dom";

import { Settings } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export default function SidebarUserPopup() {
  return (
    <NavLink title={t("Settings")} aria-label={t("Settings")} to="/settings/organization" className={({ isActive }) => cn(
      "flex h-[var(--sidebar-row-h)] min-w-0 flex-1 items-center gap-2.5 rounded-md border px-2 text-[0.8125rem] font-medium",
      isActive ? "border-border bg-card font-semibold text-foreground shadow-xs" : "border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground",
    )}>
      <Settings aria-hidden="true" className="size-4 shrink-0" />
      <span className="truncate">{t("Settings")}</span>
    </NavLink>
  );
}
