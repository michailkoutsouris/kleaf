import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { AlertCircle, Link2, Loader2, Unlink } from "@/components/ui/phosphor-icons";
import { authClient, forceSessionRefresh } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { createClientMutationId } from "@/lib/rpc-client";
import {
  SettingsButtonContent,
  SETTINGS_MOBILE_ICON_BUTTON_CLASS,
} from "@/components/settings/SettingsButtonContent";

interface LinkedAccount {
  id: string;
  providerId: string;
  createdAt: string;
}

const PROVIDERS = [
  {
    id: "google",
    label: "Google",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24">
        <path
          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
          fill="#4285F4"
        />
        <path
          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          fill="#34A853"
        />
        <path
          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
          fill="#FBBC05"
        />
        <path
          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          fill="#EA4335"
        />
      </svg>
    ),
  },
  {
    id: "microsoft",
    label: "Microsoft",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 21 21">
        <rect x="1" y="1" width="9" height="9" fill="#F25022" />
        <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
        <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
        <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
      </svg>
    ),
  },
  {
    id: "facebook",
    label: "Facebook",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="#1877F2">
        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
      </svg>
    ),
  },
] as const;

const LinkedAccountsCard = () => {
  const { toast } = useToast();
  const [accounts, setAccounts] = useState<LinkedAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [unlinkLoading, setUnlinkLoading] = useState<string | null>(null);
  const [linkLoading, setLinkLoading] = useState<string | null>(null);

  const fetchAccounts = useCallback(async () => {
    try {
      setFetchError(false);
      const res = await fetch("/api/user/linked-accounts", {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch");
      const data = await res.json();
      setAccounts(data.accounts || []);
    } catch (error) {
      console.error("Failed to fetch linked accounts:", error);
      setFetchError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAccounts();
  }, [fetchAccounts]);

  const handleUnlink = async (providerId: string) => {
    setUnlinkLoading(providerId);
    try {
      const res = await fetch("/api/user/unlink-account", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": createClientMutationId(),
        },
        credentials: "include",
        body: JSON.stringify({ providerId }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to unlink account");
      }

      setAccounts((prev) => prev.filter((a) => a.providerId !== providerId));
      try {
        await forceSessionRefresh();
      } catch {
        // Non-fatal — account is already unlinked in DB
      }
      toast({
        title: t("Account unlinked"),
        description: t("Account unlinked successfully"),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      toast({
        title: t("Couldn't save changes"),
        description:
          message.includes("only authentication")
            ? t("Cannot unlink your only authentication method")
            : t("Failed to unlink account"),
        variant: "destructive",
      });
    } finally {
      setUnlinkLoading(null);
    }
  };

  // Detect link-error query params set by Better Auth's error redirect
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linkError = params.get("error");
    if (!linkError) return;

    // Map Better Auth error codes to user-friendly messages
    let description: string;
    switch (linkError) {
      case "email_doesn't_match":
        description = t(
          "The social account email does not match your account email. Contact support if you need to link a different email."
        );
        break;
      case "account_already_linked_to_different_user":
        description = t(
          "This social account is already linked to another user."
        );
        break;
      case "unable_to_link_account":
        description = t("Unable to link this account. Please try again.");
        break;
      default:
        description = t("Failed to link account. Please try again.");
    }

    toast({ title: t("Couldn't connect"), description, variant: "destructive" });

    // Clean the error params from the URL without a navigation
    params.delete("error");
    params.delete("error_description");
    const clean =
      window.location.pathname +
      (params.toString() ? `?${params.toString()}` : "");
    window.history.replaceState({}, "", clean);
  }, [toast]);

  const handleLink = async (provider: string) => {
    setLinkLoading(provider);
    try {
      await authClient.linkSocial({
        provider: provider as "google" | "microsoft" | "facebook",
        callbackURL: "/settings/account",
        errorCallbackURL: "/settings/account",
      });
    } catch (error) {
      console.error("Failed to link account:", error);
      toast({
        title: t("Couldn't connect"),
        description: t("Failed to link account. Please try again."),
        variant: "destructive",
      });
      setLinkLoading(null);
    }
  };

  const isConnected = (providerId: string) =>
    accounts.some((a) => a.providerId === providerId);

  const getLinkedDate = (providerId: string) => {
    const account = accounts.find((a) => a.providerId === providerId);
    if (!account?.createdAt) return null;
    return new Date(account.createdAt).toLocaleDateString();
  };

  const SECTION_DESCRIPTION = t(
    "Manage social sign-in accounts linked to your profile",
  );

  if (loading) {
    return (
      <SettingsSection
        title={t("Linked Accounts")}
        description={t("Loading...")}
      />
    );
  }

  if (fetchError) {
    return (
      <SettingsSection
        title={t("Linked Accounts")}
        description={SECTION_DESCRIPTION}
      >
        <Alert>
          <div className="flex items-center gap-3">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <AlertDescription className="flex-1">
              {t("Failed to load linked accounts")}
            </AlertDescription>
          </div>
        </Alert>
      </SettingsSection>
    );
  }

  return (
    <SettingsSection
      title={t("Linked Accounts")}
      description={SECTION_DESCRIPTION}
    >
      {/* No empty state here: the panel always lists every provider, and each
          row already says "Not connected" — an extra banner just repeated it. */}
      <SettingsPanel>
        {PROVIDERS.map((provider) => {
          const connected = isConnected(provider.id);
          const linkedDate = getLinkedDate(provider.id);

          return (
            <SettingsRow
              key={provider.id}
              title={
                <span className="flex items-center gap-2">
                  <span
                    className="flex h-5 w-5 items-center justify-center"
                    aria-hidden="true"
                  >
                    {provider.icon}
                  </span>
                  {t(provider.label)}
                </span>
              }
              description={
                connected
                  ? `${t("Connected")}${linkedDate ? ` · ${t("Linked on")} ${linkedDate}` : ""}`
                  : t("Not connected")
              }
            >
              {connected ? (
                <Button
                  variant="outline"
                  size="settings-inline"
                  className={cn(
                    SETTINGS_MOBILE_ICON_BUTTON_CLASS,
                    "text-destructive hover:text-destructive",
                  )}
                  disabled={unlinkLoading === provider.id}
                  onClick={() => handleUnlink(provider.id)}
                  aria-label={
                    unlinkLoading === provider.id
                      ? t("Unlinking...")
                      : t("Unlink")
                  }
                  title={
                    unlinkLoading === provider.id
                      ? t("Unlinking...")
                      : t("Unlink")
                  }
                >
                  <SettingsButtonContent
                    icon={
                      unlinkLoading === provider.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Unlink className="h-3.5 w-3.5" />
                      )
                    }
                    label={
                      unlinkLoading === provider.id
                        ? t("Unlinking...")
                        : t("Unlink")
                    }
                  />
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="settings-inline"
                  className={SETTINGS_MOBILE_ICON_BUTTON_CLASS}
                  disabled={linkLoading === provider.id}
                  onClick={() => handleLink(provider.id)}
                  aria-label={
                    linkLoading === provider.id
                      ? t("Linking...")
                      : t("Link Account")
                  }
                  title={
                    linkLoading === provider.id
                      ? t("Linking...")
                      : t("Link Account")
                  }
                >
                  <SettingsButtonContent
                    icon={
                      linkLoading === provider.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Link2 className="h-3.5 w-3.5" />
                      )
                    }
                    label={
                      linkLoading === provider.id
                        ? t("Linking...")
                        : t("Link Account")
                    }
                  />
                </Button>
              )}
            </SettingsRow>
          );
        })}
      </SettingsPanel>
    </SettingsSection>
  );
};

export default LinkedAccountsCard;
