import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bug,
  Building2,
  Circle,
  Info,
  Monitor,
  Moon,
  Settings,
  Sun,
} from "@/components/ui/phosphor-icons";

import { AboutDialog } from "@/components/AboutDialog";
import { Button } from "@/components/ui/button";
import { AnimatedIcon } from "@/components/ui/animated-action-icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useUserPreferencesSync } from "@/context/UserPreferencesSyncContext";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { newIssueUrl } from "@/lib/project-links";
import { cn } from "@/lib/utils";
import { APP_VERSION } from "@/lib/version";

interface SidebarUserPopupProps {
  collapsed: boolean;
}

/** The sidebar's settings menu: this computer's preferences and the business settings. */
export default function SidebarUserPopup({ collapsed }: SidebarUserPopupProps) {
  const navigate = useNavigate();
  const {
    theme,
    language,
    borderRadius,
    pendingFields,
    setThemePreference,
    setLanguagePreference,
    setBorderRadiusPreference,
  } = useUserPreferencesSync();
  const { toast } = useToast();

  const [open, setOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const preferenceControlsLocked =
    pendingFields.theme || pendingFields.language || pendingFields.borderRadius;

  const handleNavigate = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  const handleThemeSelect = async (
    newTheme: "light" | "dark" | "system",
    e: React.MouseEvent<HTMLButtonElement>,
  ) => {
    if (preferenceControlsLocked || newTheme === theme) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX || rect.left + rect.width / 2;
    const y = e.clientY || rect.top + rect.height / 2;

    const result = await setThemePreference(newTheme, {
      transitionOrigin: { x, y },
    });
    if (!result.success) {
      toast({
        variant: "destructive",
        title: t("Couldn't save changes"),
        description: t(result.error || "Failed to update preferences"),
      });
    }
  };

  const handleBorderRadiusToggle = async (radius: "rounded" | "sharp") => {
    if (preferenceControlsLocked || radius === borderRadius) return;
    const result = await setBorderRadiusPreference(radius);
    if (!result.success) {
      toast({
        variant: "destructive",
        title: t("Couldn't save changes"),
        description: t(result.error || "Failed to update preferences"),
      });
    }
  };

  const handleLanguageChange = async (lang: "el" | "en") => {
    if (preferenceControlsLocked || lang === language) return;
    const result = await setLanguagePreference(lang);
    if (!result.success) {
      toast({
        variant: "destructive",
        title: t("Couldn't save changes"),
        description: t(result.error || "Failed to update preferences"),
      });
    }
  };

  const menuContent = (
    <>
      {/* Theme toggle + Border radius toggle + Language toggle — top */}
      <div
        className="flex flex-wrap items-center gap-2 px-3 py-2.5"
        onClick={(e) => e.preventDefault()}
      >
        <div
          className="flex shrink-0 items-center gap-0.5 rounded-lg border border-border bg-secondary/50 p-0.5"
          aria-disabled={preferenceControlsLocked}
        >
          <button
            type="button"
            disabled={preferenceControlsLocked}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-md transition-colors disabled:pointer-events-none disabled:opacity-50 lg:h-7 lg:w-7",
              theme === "light"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={(e) => handleThemeSelect("light", e)}
            aria-label={t("Light mode")}
          >
            <Sun className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={preferenceControlsLocked}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-md transition-colors disabled:pointer-events-none disabled:opacity-50 lg:h-7 lg:w-7",
              theme === "system"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={(e) => handleThemeSelect("system", e)}
            aria-label={t("System theme")}
          >
            <Monitor className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={preferenceControlsLocked}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-md transition-colors disabled:pointer-events-none disabled:opacity-50 lg:h-7 lg:w-7",
              theme === "dark"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={(e) => handleThemeSelect("dark", e)}
            aria-label={t("Dark mode")}
          >
            <Moon className="h-3.5 w-3.5" />
          </button>
        </div>

        <div
          className="flex shrink-0 items-center gap-0.5 rounded-lg border border-border bg-secondary/50 p-0.5"
          aria-disabled={preferenceControlsLocked}
        >
          <button
            type="button"
            disabled={preferenceControlsLocked}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-md transition-colors disabled:pointer-events-none disabled:opacity-50 lg:h-7 lg:w-7",
              borderRadius === "rounded"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => handleBorderRadiusToggle("rounded")}
            aria-label={t("Rounded corners")}
          >
            <Circle className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={preferenceControlsLocked}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-md transition-colors disabled:pointer-events-none disabled:opacity-50 lg:h-7 lg:w-7",
              borderRadius === "sharp"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => handleBorderRadiusToggle("sharp")}
            aria-label={t("Sharp corners")}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3.5 w-3.5"
            >
              <rect width="18" height="18" x="3" y="3" rx="0" />
            </svg>
          </button>
        </div>

        <div
          className="flex shrink-0 items-center gap-0.5 rounded-lg border border-border bg-secondary/50 p-0.5"
          aria-disabled={preferenceControlsLocked}
        >
          <button
            type="button"
            disabled={preferenceControlsLocked}
            className={cn(
              "flex h-10 items-center justify-center rounded-md px-3 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 lg:h-7 lg:px-2",
              language === "el"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => handleLanguageChange("el")}
          >
            EL
          </button>
          <button
            type="button"
            disabled={preferenceControlsLocked}
            className={cn(
              "flex h-10 items-center justify-center rounded-md px-3 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 lg:h-7 lg:px-2",
              language === "en"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => handleLanguageChange("en")}
          >
            EN
          </button>
        </div>
      </div>

      <DropdownMenuSeparator />

      {/* Navigation items */}
      <DropdownMenuItem
        data-icon-target="true"
        onClick={() => handleNavigate("/settings/organization")}
      >
        <AnimatedIcon icon={Building2} className="h-4 w-4" />
        {t("Business profile")}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {/* The desktop shell opens the tracker in the system browser; the app sends nothing. */}
      <DropdownMenuItem
        data-icon-target="true"
        onClick={() => window.open(newIssueUrl(APP_VERSION), "_blank", "noopener,noreferrer")}
      >
        <AnimatedIcon icon={Bug} className="h-4 w-4" />
        {t("Report an issue")}
      </DropdownMenuItem>
      <DropdownMenuItem data-icon-target="true" onClick={() => setAboutOpen(true)}>
        <AnimatedIcon icon={Info} className="h-4 w-4" />
        {t("About LM Korvin")}
      </DropdownMenuItem>
    </>
  );

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          {collapsed ? (
            <Button
              type="button"
              variant="ghost"
              data-icon-target="true"
              className="h-10 w-10 rounded-md px-0 text-muted-foreground transition-[color,box-shadow] duration-300 ease-out hover:bg-transparent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={t("Settings")}
            >
              <AnimatedIcon icon={Settings} className="h-5 w-5" />
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              data-icon-target="true"
              className="korvin-user-menu-trigger w-full min-w-0 justify-start gap-2.5 px-2 text-left"
            >
              <AnimatedIcon icon={Settings} className="h-5 w-5 shrink-0" />
              <span className="truncate text-sm font-medium">{t("Settings")}</span>
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align={collapsed ? "center" : "start"}
          sideOffset={8}
          className="z-[120] w-fit max-w-[calc(100vw-1rem)]"
        >
          {menuContent}
        </DropdownMenuContent>
      </DropdownMenu>
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </>
  );
}
