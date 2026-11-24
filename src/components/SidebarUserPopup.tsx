import { useState, type MouseEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  Circle,
  CreditCard,
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
} from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { AnimatedIcon } from "@/components/ui/animated-action-icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  NotificationCenter,
  useInvitationCount,
} from "@/components/NotificationCenter";
import { UserAvatar } from "@/components/UserAvatar";
import { useAuth } from "@/context/AuthContext";
import { useUserPreferencesSync } from "@/context/UserPreferencesSyncContext";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface SidebarUserPopupProps {
  collapsed: boolean;
  onNotificationOpen?: () => void;
}

export default function SidebarUserPopup({
  collapsed,
  onNotificationOpen,
}: SidebarUserPopupProps) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const {
    theme,
    language,
    borderRadius,
    pendingFields,
    setThemePreference,
    setLanguagePreference,
    setBorderRadiusPreference,
  } = useUserPreferencesSync();
  const invitationCount = useInvitationCount();
  const { toast } = useToast();

  const [open, setOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  if (!user) return null;

  const displayName =
    [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;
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

  const handleLogout = async () => {
    setOpen(false);
    await logout();
  };

  const handleNotificationOpen = () => {
    setOpen(false);
    if (onNotificationOpen) {
      onNotificationOpen();
      return;
    }
    setNotifOpen(true);
  };

  const handleNotificationClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    handleNotificationOpen();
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
        onClick={handleNotificationOpen}
      >
        <span className="relative inline-flex">
          <AnimatedIcon icon={Bell} className="h-4 w-4" />
          {invitationCount > 0 ? (
            <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-accent" />
          ) : null}
        </span>
        {t("Notifications")}
      </DropdownMenuItem>

      <DropdownMenuItem
        data-icon-target="true"
        onClick={() => handleNavigate("/settings/account")}
      >
        <AnimatedIcon icon={Settings} className="h-4 w-4" />
        {t("Account Settings")}
      </DropdownMenuItem>

      <DropdownMenuItem
        data-icon-target="true"
        onClick={() => handleNavigate("/settings/billing")}
      >
        <AnimatedIcon icon={CreditCard} className="h-4 w-4" />
        {t("Subscriptions & usage")}
      </DropdownMenuItem>

      <DropdownMenuSeparator />

      <DropdownMenuItem
        data-icon-target="true"
        className="text-destructive focus:text-destructive focus:bg-destructive/10"
        onClick={handleLogout}
      >
        <AnimatedIcon icon={LogOut} className="h-4 w-4" />
        {t("Logout")}
      </DropdownMenuItem>
    </>
  );

  return (
    <>
      {collapsed ? (
        <>
          <Button
            type="button"
            variant="ghost"
            data-icon-target="true"
            className="h-10 w-10 rounded-md px-0 text-muted-foreground transition-[color,box-shadow] duration-300 ease-out hover:bg-transparent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            onClick={handleNotificationOpen}
            aria-label={t("Notifications")}
          >
            <span className="relative inline-flex">
              <AnimatedIcon icon={Bell} className="h-5 w-5" />
              {invitationCount > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-accent" />
              ) : null}
            </span>
          </Button>

          <DropdownMenu open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger asChild>
              <div
                role="button"
                tabIndex={0}
                aria-label={t("Open user menu")}
                className="relative flex h-10 w-10 items-center justify-center rounded-md text-left transition-[color,box-shadow] duration-300 ease-out hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <UserAvatar className="h-8 w-8 shrink-0 text-[0.65rem]" />
              </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side="top"
              align="center"
              sideOffset={8}
              className="z-[120] w-fit max-w-[calc(100vw-1rem)]"
            >
              {menuContent}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      ) : (
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger asChild>
            <div
              role="button"
              tabIndex={0}
              aria-label={t("Open user menu")}
              className={cn(
                "korvin-user-menu-trigger relative flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left transition-[background-color,color,box-shadow] hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                "min-w-0",
              )}
            >
              <UserAvatar className="h-8 w-8 shrink-0 text-[0.65rem]" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{displayName}</p>
                <p className="truncate text-[0.68rem] text-muted-foreground">
                  {user.email}
                </p>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                data-icon-target="true"
                className="korvin-user-notification-button relative ml-auto shrink-0 rounded-md text-muted-foreground hover:bg-transparent hover:text-foreground"
                aria-label={t("Notifications")}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onClick={handleNotificationClick}
              >
                <AnimatedIcon icon={Bell} className="h-5 w-5" />
                {invitationCount > 0 ? (
                  <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent" />
                ) : null}
              </Button>
            </div>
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
      )}

      {/* Notification Center Sheet */}
      {!onNotificationOpen ? (
        <NotificationCenter open={notifOpen} onOpenChange={setNotifOpen} />
      ) : null}
    </>
  );
}
