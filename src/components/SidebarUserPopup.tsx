import { NavLink } from "react-router-dom";

import { MODULES } from "@/lib/modules";
import { PreferencesPopup } from "@/components/settings/PreferencesPopup";
import { t } from "@/lib/i18n";
import { NAV_ITEM_CLASS } from "@/components/ui/nav-item";
import { cn } from "@/lib/utils";

const { settings } = MODULES;

export default function SidebarUserPopup() {
  return (
    <>
      <NavLink title={t(settings.label)} aria-label={t(settings.label)} to={settings.path} className={cn(NAV_ITEM_CLASS, "flex-1")}>
        <settings.icon aria-hidden="true" className="size-4 shrink-0" />
        <span className="truncate">{t(settings.label)}</span>
      </NavLink>
      <PreferencesPopup />
    </>
  );
}
