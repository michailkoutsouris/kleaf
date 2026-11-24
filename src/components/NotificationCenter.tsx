import { useEffect, useState, useCallback } from "react";
import { Bell, Check, X, Loader2 } from "@/components/ui/phosphor-icons";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { authClient } from "@/lib/auth-client";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { getLanguage, t } from "@/lib/i18n";

interface Invitation {
  id: string;
  organizationId: string;
  organizationName?: string;
  organizationSlug?: string;
  role: string;
  status: string;
  inviterEmail?: string;
  inviterId?: string;
  inviter?: {
    user?: {
      name?: string;
      email?: string;
    };
  };
  expiresAt?: string | Date;
  organization?: { name?: string; slug?: string };
  createdAt?: string | Date;
}

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

interface NotificationCenterProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const INVITATION_EVENT = "korvin:invitations-changed";

function emitInvitationChange() {
  window.dispatchEvent(new Event(INVITATION_EVENT));
}

/**
 * Hook that returns the number of pending invitations for the current user.
 */
export function useInvitationCount(): number {
  const { isAuthenticated } = useAuth();
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) {
      setCount(0);
      return;
    }

    let cancelled = false;

    const fetchCount = async () => {
      try {
        const result = await authClient.organization.listUserInvitations();
        if (cancelled) return;
        if (result.data) {
          const pending = (result.data as unknown as Invitation[]).filter(
            (inv) => inv.status === "pending",
          );
          setCount(pending.length);
        }
      } catch {
        // silently fail
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void fetchCount();
      }
    };

    fetchCount();
    window.addEventListener(INVITATION_EVENT, fetchCount);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      cancelled = true;
      window.removeEventListener(INVITATION_EVENT, fetchCount);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isAuthenticated]);

  return count;
}

export function NotificationCenter({
  open,
  onOpenChange,
}: NotificationCenterProps) {
  const { refreshProfile } = useAuth();
  const { toast } = useToast();
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const dateFormatter = new Intl.DateTimeFormat(
    getLanguage() === "en" ? "en-GB" : "el-GR",
    {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    },
  );

  const fetchInvitations = useCallback(async () => {
    setLoading(true);
    try {
      const result = await authClient.organization.listUserInvitations();
      if (result.data) {
        const pending = (result.data as unknown as Invitation[]).filter(
          (inv) => inv.status === "pending",
        );
        setInvitations(pending);
      }
    } catch {
      // silently fail
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      fetchInvitations();
    }
  }, [open, fetchInvitations]);

  const handleAccept = async (invitationId: string) => {
    setActionLoading(invitationId);
    try {
      await authClient.organization.acceptInvitation({ invitationId });
      setInvitations((prev) => prev.filter((inv) => inv.id !== invitationId));
      await refreshProfile();
      emitInvitationChange();
      toast({
        title: t("Invitation accepted"),
        description: t("Your organization access is now active."),
      });
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error
            ? error.message
            : t("Failed to accept invitation"),
        variant: "destructive",
      });
    } finally {
      setActionLoading(null);
    }
  };

  const handleReject = async (invitationId: string) => {
    setActionLoading(invitationId);
    try {
      await authClient.organization.rejectInvitation({ invitationId });
      setInvitations((prev) => prev.filter((inv) => inv.id !== invitationId));
      emitInvitationChange();
      toast({
        title: t("Invitation declined"),
        description: t("The invitation has been removed from your list."),
      });
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error
            ? error.message
            : t("Failed to reject invitation"),
        variant: "destructive",
      });
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="max-sm:h-dvh max-sm:w-screen max-sm:max-w-none max-sm:border-0 w-full max-w-md overflow-hidden p-0 sm:inset-y-6 sm:right-6 sm:h-[calc(100vh-3rem)] sm:rounded-lg sm:shadow-2xl sm:ring-1 sm:ring-border/60"
      >
        <div className="flex h-full min-h-0 flex-col">
          <SheetHeader className="border-b border-border px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <SheetTitle className="text-base">
                  {t("Notifications")}
                </SheetTitle>
                <SheetDescription className="sr-only">
                  {t("Pending organization invitations")}
                </SheetDescription>
              </div>
              <SheetClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label={t("Close notifications")}
                >
                  <X className="h-4 w-4" />
                </Button>
              </SheetClose>
            </div>
          </SheetHeader>

          <div className="flex min-h-0 flex-1 flex-col">
            {loading ? (
              <div className="space-y-3 p-4">
                <Skeleton className="h-16 w-full rounded-lg" />
                <Skeleton className="h-16 w-full rounded-lg" />
                <Skeleton className="h-16 w-full rounded-lg" />
              </div>
            ) : invitations.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-muted-foreground">
                <Bell className="h-10 w-10 opacity-30" />
                <p className="text-sm">{t("No pending notifications")}</p>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto px-1">
                {invitations.map((inv, idx) => (
                  <div key={inv.id}>
                    {idx > 0 ? <Separator /> : null}
                    <div className="px-4 py-4">
                      <div className="space-y-3 rounded-lg border border-border bg-secondary/20 p-4">
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-medium">
                            {t("Organization Invitation")}
                          </p>
                          <p className="truncate text-base font-semibold">
                            {inv.organizationName ||
                              inv.organization?.name ||
                              inv.organizationSlug ||
                              inv.organizationId}
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="secondary">
                              {t(ROLE_LABELS[inv.role] || inv.role)}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {t("Invited by")}{" "}
                              {inv.inviter?.user?.name ||
                                inv.inviter?.user?.email ||
                                inv.inviterEmail ||
                                t("LM Korvin team")}
                            </span>
                          </div>
                        </div>

                        <div className="grid gap-1 text-xs text-muted-foreground">
                          {inv.createdAt ? (
                            <p>
                              {t("Sent")}:{" "}
                              {dateFormatter.format(new Date(inv.createdAt))}
                            </p>
                          ) : null}
                          {inv.expiresAt ? (
                            <p>
                              {t("Expires")}:{" "}
                              {dateFormatter.format(new Date(inv.expiresAt))}
                            </p>
                          ) : null}
                          {inv.organizationSlug ? (
                            <p>
                              {t("Slug")}: {inv.organizationSlug}
                            </p>
                          ) : null}
                        </div>

                        <div className="grid gap-2 sm:grid-cols-2">
                          <Button
                            className="w-full"
                            onClick={() => handleAccept(inv.id)}
                            disabled={actionLoading === inv.id}
                          >
                            {actionLoading === inv.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Check className="h-4 w-4" />
                            )}
                            {t("Accept invitation")}
                          </Button>
                          <Button
                            variant="outline"
                            className="w-full"
                            onClick={() => handleReject(inv.id)}
                            disabled={actionLoading === inv.id}
                          >
                            <X className="h-4 w-4" />
                            {t("Decline invitation")}
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

