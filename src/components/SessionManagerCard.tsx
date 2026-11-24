import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  SettingsEmptyState,
  SettingsSection,
} from "@/components/ui/settings-panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import {
  AlertCircle,
  Loader2,
  Monitor,
  Smartphone,
  Globe,
  LogOut,
  RefreshCw,
  Shield,
  Trash2,
  X,
} from "@/components/ui/phosphor-icons";
import { authClient, useSession, forceSessionRefresh, notifySessionInvalidation } from "@/lib/auth-client";
import {
  SettingsButtonContent,
  SETTINGS_MOBILE_ICON_BUTTON_CLASS,
} from "@/components/settings/SettingsButtonContent";
import { cn } from "@/lib/utils";

interface SessionInfo {
  id: string;
  token: string;
  userId: string;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/**
 * Parse a user-agent string into a short readable label.
 * Intentionally simple — covers the major browsers and OS combos
 * without pulling in a full UA parsing library.
 */
function parseUserAgent(ua?: string | null): { browser: string; os: string; isMobile: boolean } {
  if (!ua) return { browser: t("Unknown"), os: t("Unknown"), isMobile: false };

  const isMobile = /mobile|android|iphone|ipad/i.test(ua);

  let browser = t("Unknown");
  if (/edg/i.test(ua)) browser = "Edge";
  else if (/opr|opera/i.test(ua)) browser = "Opera";
  else if (/chrome|chromium|crios/i.test(ua)) browser = "Chrome";
  else if (/firefox|fxios/i.test(ua)) browser = "Firefox";
  else if (/safari/i.test(ua) && !/chrome/i.test(ua)) browser = "Safari";

  let os = t("Unknown");
  if (/windows/i.test(ua)) os = "Windows";
  else if (/mac os|macintosh/i.test(ua)) os = "macOS";
  else if (/linux/i.test(ua)) os = "Linux";
  else if (/android/i.test(ua)) os = "Android";
  else if (/iphone|ipad|ios/i.test(ua)) os = "iOS";

  return { browser, os, isMobile };
}

function formatDate(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const SessionManagerCard = () => {
  const { toast } = useToast();
  const { data: currentSession } = useSession();

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [revokeLoading, setRevokeLoading] = useState<string | null>(null);
  const [revokeAllLoading, setRevokeAllLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const currentSessionToken = currentSession?.session?.token;

  const fetchSessions = useCallback(async (showRefresh = false) => {
    try {
      if (showRefresh) setRefreshing(true);
      setFetchError(false);

      // Bypass Better Auth cookie cache so we always get the true session list
      await forceSessionRefresh();
      const result = await authClient.listSessions();

      if (result.error) {
        throw new Error(result.error.message || "Failed to fetch sessions");
      }

      setSessions((result.data as SessionInfo[]) || []);
    } catch (error) {
      console.error("Failed to fetch sessions:", error);
      setFetchError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  const handleRevokeSession = async (sessionToken: string) => {
    setRevokeLoading(sessionToken);
    try {
      const result = await authClient.revokeSession({
        token: sessionToken,
      });

      if (result.error) {
        throw new Error(result.error.message || t("Failed to revoke session"));
      }

      // Optimistically remove the session, then re-fetch the authoritative list
      setSessions((prev) => prev.filter((s) => s.token !== sessionToken));
      toast({
        title: t("Session revoked"),
        description: t("Session revoked successfully"),
      });
      // Notify other tabs in this browser so they revalidate immediately.
      await notifySessionInvalidation("session_revoked");
      // Re-fetch so the list reflects the true server state
      await fetchSessions();
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      toast({
        title: t("Couldn't delete"),
        description: message || t("Failed to revoke session"),
        variant: "destructive",
      });
    } finally {
      setRevokeLoading(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setRevokeAllLoading(true);
    try {
      const result = await authClient.revokeOtherSessions();

      if (result.error) {
        throw new Error(result.error.message || t("Failed to revoke sessions"));
      }

      // Optimistically keep only the current session, then re-fetch
      setSessions((prev) => prev.filter((s) => s.token === currentSessionToken));
      toast({
        title: t("Sessions revoked"),
        description: t("All other sessions have been revoked"),
      });
      // Notify other tabs in this browser so they revalidate immediately.
      await notifySessionInvalidation("all_other_sessions_revoked");
      // Re-fetch so the list reflects the true server state
      await fetchSessions();
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      toast({
        title: t("Couldn't delete"),
        description: message || t("Failed to revoke sessions"),
        variant: "destructive",
      });
    } finally {
      setRevokeAllLoading(false);
    }
  };

  const otherSessions = sessions.filter((s) => s.token !== currentSessionToken);

  const SECTION_DESCRIPTION = t(
    "Manage devices and sessions signed into your account",
  );

  if (loading) {
    return (
      <SettingsSection
        title={t("Active Sessions")}
        description={t("Loading...")}
      />
    );
  }

  if (fetchError) {
    return (
      <SettingsSection
        title={t("Active Sessions")}
        description={SECTION_DESCRIPTION}
      >
        <Alert>
          <div className="flex items-center gap-3">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <AlertDescription className="flex-1">
              {t("Failed to load sessions")}
            </AlertDescription>
          </div>
        </Alert>
      </SettingsSection>
    );
  }

  return (
    <SettingsSection
      title={t("Active Sessions")}
      description={SECTION_DESCRIPTION}
      actions={
        <>
          <Button
              variant="ghost"
              size="icon"
              className="shrink-0"
              onClick={() => fetchSessions(true)}
              disabled={refreshing}
              aria-label={t("Refresh")}
            >
              <RefreshCw
                className={cn(
                  "h-4 w-4 transition-transform duration-500",
                  refreshing && "animate-spin",
                )}
              />
            </Button>
            {otherSessions.length > 0 && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="destructive"
                    size="settings-action"
                    className="min-w-0 flex-1 sm:flex-1 sm:w-auto sm:min-w-0 lg:flex-none lg:w-[15rem] lg:min-w-[15rem]"
                    disabled={revokeAllLoading}
                    aria-label={t("Revoke all other sessions")}
                    title={t("Revoke all other sessions")}
                  >
                    <SettingsButtonContent
                      icon={
                        revokeAllLoading ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <LogOut className="h-4 w-4" />
                        )
                      }
                      label={t("Revoke all other sessions")}
                      showLabelOnMobile
                    />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("Revoke all other sessions?")}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t("This will sign out all other devices and browsers. Only your current session will remain active.")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>
                      <X className="h-4 w-4" />
                      {t("Cancel")}
                    </AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      onClick={handleRevokeOtherSessions}
                    >
                      <Trash2 className="h-4 w-4" />
                      {t("Revoke all")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
        </>
      }
    >
      <div className="space-y-4">
        {/* Current session */}
        {sessions
          .filter((s) => s.token === currentSessionToken)
          .map((session) => {
            const { browser, os, isMobile } = parseUserAgent(session.userAgent);
            const DeviceIcon = isMobile ? Smartphone : Monitor;

            return (
              <div
                key={session.id}
                className="flex items-center gap-3 rounded-lg border border-primary/20 bg-primary/5 p-3"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-background">
                  <DeviceIcon className="h-5 w-5 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-medium leading-none">
                      {browser} · {os}
                    </p>
                    <span className="inline-flex h-5 items-center gap-1 rounded-full bg-primary/10 px-2 text-xs font-medium leading-none text-primary">
                      <Shield className="h-3 w-3" />
                      {t("Current")}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {session.ipAddress ? (
                      <>
                        <Globe className="mr-1 inline h-3 w-3" />
                        {session.ipAddress}
                        {" · "}
                      </>
                    ) : null}
                    {t("Last active")} {formatDate(session.updatedAt)}
                  </p>
                </div>
              </div>
            );
          })}

        {/* Other sessions */}
        {otherSessions.map((session) => {
          const { browser, os, isMobile } = parseUserAgent(session.userAgent);
          const DeviceIcon = isMobile ? Smartphone : Monitor;

          return (
            <div
              key={session.id}
              className="flex items-center gap-3 rounded-lg border p-3"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-background">
                <DeviceIcon className="h-5 w-5 text-muted-foreground" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">
                  {browser} · {os}
                </p>
                <p className="text-xs text-muted-foreground truncate">
                  {session.ipAddress ? (
                    <>
                      <Globe className="mr-1 inline h-3 w-3" />
                      {session.ipAddress}
                      {" · "}
                    </>
                  ) : null}
                  {t("Last active")} {formatDate(session.updatedAt)}
                </p>
              </div>
              <Button
                variant="outline"
                size="settings-inline"
                className={cn(
                  SETTINGS_MOBILE_ICON_BUTTON_CLASS,
                  "text-destructive hover:text-destructive",
                )}
                disabled={revokeLoading === session.token}
                onClick={() => handleRevokeSession(session.token)}
                aria-label={t("Revoke")}
                title={t("Revoke")}
              >
                <SettingsButtonContent
                  icon={
                    revokeLoading === session.token ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <LogOut className="h-3.5 w-3.5" />
                    )
                  }
                  label={t("Revoke")}
                />
              </Button>
            </div>
          );
        })}

        {sessions.length === 0 && (
          <SettingsEmptyState icon={Monitor}>
            {t("No active sessions found")}
          </SettingsEmptyState>
        )}
      </div>
    </SettingsSection>
  );
};

export default SessionManagerCard;
