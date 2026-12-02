import { useState } from "react";
import { NavLink } from "react-router-dom";
import {
  Bug,
  Circle,
  Info,
  Monitor,
  Moon,
  Settings,
  Sun,
  SlidersHorizontal,
} from "@/components/ui/phosphor-icons";

import { useKeyboardMacro } from "@/context/KeyboardMacroContext";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { desktop } from "@/lib/desktop";
import { AboutDialog } from "@/components/AboutDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useUserPreferencesSync } from "@/context/UserPreferencesSyncContext";
import { useToast } from "@/hooks/use-toast";
import { LANGUAGES, t, type Language } from "@/lib/i18n";
import { newIssueUrl } from "@/lib/project-links";
import { cn } from "@/lib/utils";
import { APP_VERSION } from "@/lib/version";

/** The sidebar's settings menu: this computer's preferences and the business settings. */
export default function SidebarUserPopup() {
  const { masterKey, setMasterKey } = useKeyboardMacro();
  const platform = desktop?.windowChrome.platform;
  const mac = platform === "darwin" || (!platform && /Mac/.test(navigator.platform));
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

  const handleLanguageChange = async (lang: Language) => {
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
      {/* Theme toggle + Border radius toggle — top */}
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
                ? "bg-card text-foreground ring-1 ring-inset ring-muted-foreground shadow-sm"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
            onClick={(e) => handleThemeSelect("light", e)}
            aria-pressed={theme === "light"}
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
                ? "bg-card text-foreground ring-1 ring-inset ring-muted-foreground shadow-sm"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
            onClick={(e) => handleThemeSelect("system", e)}
            aria-pressed={theme === "system"}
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
                ? "bg-card text-foreground ring-1 ring-inset ring-muted-foreground shadow-sm"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
            onClick={(e) => handleThemeSelect("dark", e)}
            aria-pressed={theme === "dark"}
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
                ? "bg-card text-foreground ring-1 ring-inset ring-muted-foreground shadow-sm"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
            onClick={() => handleBorderRadiusToggle("rounded")}
            aria-pressed={borderRadius === "rounded"}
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
                ? "bg-card text-foreground ring-1 ring-inset ring-muted-foreground shadow-sm"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
            onClick={() => handleBorderRadiusToggle("sharp")}
            aria-pressed={borderRadius === "sharp"}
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
      </div>

      <DropdownMenuSeparator />

      <DropdownMenuLabel>{t("Master key")}</DropdownMenuLabel>
      <div className="px-3 pb-2">
        <SegmentedControl ariaLabel={t("Master key")} value={masterKey} onValueChange={setMasterKey}
          itemClassName="h-7" items={[
            { value: "control", label: "Ctrl", content: "CTRL" },
            { value: "alt", label: mac ? "Option" : "Alt", content: mac ? "OPT" : "ALT" },
            { value: "meta", label: mac ? "Command" : "Super", content: mac ? "CMD" : platform === "win32" ? "WIN" : "SUPER" },
          ]} />
      </div>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>{t("Language")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={language}
        onValueChange={(value) => handleLanguageChange(value as Language)}
      >
        {(Object.keys(LANGUAGES) as Language[]).map((code) => (
          <DropdownMenuRadioItem
            key={code}
            value={code}
            disabled={preferenceControlsLocked}
            className="gap-3"
          >
            <span lang={code}>{LANGUAGES[code].name}</span>
            {"pending" in LANGUAGES[code].review ? (
              <Badge variant="secondary" icon={null} className="ml-auto">
                {t("Beta")}
              </Badge>
            ) : null}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>

    </>
  );

  return (
    <>
      <NavLink title={t("Settings")} aria-label={t("Settings")} to="/settings/organization" className={({ isActive }) => cn(
        "flex h-[1.875rem] min-w-0 flex-1 items-center gap-2.5 rounded-md border px-2 text-[0.8125rem] font-medium",
        isActive ? "border-border bg-card font-semibold text-foreground shadow-xs" : "border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}>
        <Settings aria-hidden="true" className="size-4 shrink-0" />
        <span className="truncate">{t("Settings")}</span>
      </NavLink>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Preferences")}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <SlidersHorizontal aria-hidden="true" className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          sideOffset={8}
          className="z-[120] w-fit max-w-[calc(100vw-1rem)]"
        >
          {menuContent}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="ghost" size="icon" aria-label={t("Report an issue")}
        onClick={() => window.open(newIssueUrl(APP_VERSION), "_blank", "noopener,noreferrer")}>
        <Bug aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon" aria-label={t("About LM Korvin")} onClick={() => setAboutOpen(true)}>
        <Info aria-hidden="true" />
      </Button>
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </>
  );
}
