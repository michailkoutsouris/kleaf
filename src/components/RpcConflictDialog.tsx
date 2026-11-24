import { useEffect, useMemo, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Check, Loader2, RefreshCw } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { invalidateOrganizationScope, queryClient } from "@/lib/query-client";
import {
  createClientMutationId,
  rpcMutation,
  type RpcVersionConflictDetail,
} from "@/lib/rpc-client";

type ConflictDetails = {
  currentVersion?: number;
  current?: { version?: number } & Record<string, unknown>;
  tombstone?: boolean;
};

export function RpcConflictDialog() {
  const [conflict, setConflict] = useState<RpcVersionConflictDetail | null>(null);
  const [reapplying, setReapplying] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    const handleConflict = (event: Event) => {
      const detail = (event as CustomEvent<RpcVersionConflictDetail>).detail;
      if (detail?.rpcName && detail.error) setConflict(detail);
    };
    window.addEventListener("korvin:version-conflict", handleConflict);
    return () => window.removeEventListener("korvin:version-conflict", handleConflict);
  }, []);

  const details = (conflict?.error.details ?? {}) as ConflictDetails;
  const currentVersion = useMemo(
    () => details.currentVersion ?? details.current?.version,
    [details],
  );

  // Queries made without an organization (there is no sign-in) are keyed "none".
  const invalidateConflictScope = () =>
    invalidateOrganizationScope(queryClient, conflict?.organizationId ?? "none");

  const reload = async () => {
    await invalidateConflictScope();
    setConflict(null);
  };

  const reapply = async () => {
    if (!conflict || typeof currentVersion !== "number") return;
    setReapplying(true);
    try {
      await rpcMutation(conflict.rpcName, {
        ...conflict.draft,
        expectedVersion: currentVersion,
        clientMutationId: createClientMutationId(),
      });
      await invalidateConflictScope();
      setConflict(null);
    } catch (error) {
      toast({
        title: t("Sync conflict"),
        description:
          error instanceof Error ? error.message : t("Something went wrong"),
        variant: "destructive",
      });
    } finally {
      setReapplying(false);
    }
  };

  return (
    <AlertDialog open={Boolean(conflict)} onOpenChange={(open) => !open && setConflict(null)}>
      {/* xl: the Greek footer labels ("Επαναφόρτωση τρεχουσών τιμών") need the
          extra column width to sit comfortably. */}
      <AlertDialogContent className="sm:max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("Sync conflict")}</AlertDialogTitle>
          <AlertDialogDescription>
            {details.tombstone
              ? t("This record was deleted elsewhere. Your unsaved changes were kept for review.")
              : t("This record changed elsewhere. Your unsaved changes were kept for review.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {typeof currentVersion === "number" ? (
          <p className="text-sm text-muted-foreground" role="status">
            {t("Current server version")}: {currentVersion}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => void reload()}>
            <RefreshCw className="h-4 w-4" />
            {t("Reload current values")}
          </AlertDialogCancel>
          {typeof currentVersion === "number" && !details.tombstone ? (
            <AlertDialogAction
              disabled={reapplying}
              onClick={(event) => {
                event.preventDefault();
                void reapply();
              }}
            >
              {reapplying ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {reapplying ? t("Saving...") : t("Reapply my changes")}
            </AlertDialogAction>
          ) : null}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
