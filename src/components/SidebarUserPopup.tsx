import { NavLink } from "react-router-dom";

import { PreferencesPopup } from "@/components/settings/PreferencesPopup";
import { Settings } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { NAV_ITEM_CLASS } from "@/components/ui/nav-item";
import { cn } from "@/lib/utils";

export default function SidebarUserPopup() {
  return (
    <>
      <NavLink title={t("Settings")} aria-label={t("Settings")} to="/settings/organization" className={cn(NAV_ITEM_CLASS, "flex-1")}>
        <Settings aria-hidden="true" className="size-4 shrink-0" />
        <span className="truncate">{t("Settings")}</span>
      </NavLink>
      <PreferencesPopup />
    </>
  );
}
