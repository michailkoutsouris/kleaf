import { useEffect, useMemo, useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CheckIcon, ArrowClockwiseIcon } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { invalidateAllRpc } from "@/lib/query-client";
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
    window.addEventListener("kleaf:version-conflict", handleConflict);
    return () => window.removeEventListener("kleaf:version-conflict", handleConflict);
  }, []);

  const details = (conflict?.error.details ?? {}) as ConflictDetails;
  const currentVersion = useMemo(
    () => details.currentVersion ?? details.current?.version,
    [details],
  );

  const reload = async () => {
    invalidateAllRpc();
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
      invalidateAllRpc();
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
    <ConfirmDialog
      open={Boolean(conflict)}
      onClose={() => setConflict(null)}
      // xl: the Greek footer labels ("Επαναφόρτωση τρεχουσών τιμών") need the
      // extra column width to sit comfortably.
      size="xl"
      title={t("Sync conflict")}
      description={
        details.tombstone
          ? t("This record was deleted elsewhere. Your unsaved changes were kept for review.")
          : t("This record changed elsewhere. Your unsaved changes were kept for review.")
      }
      confirmLabel={t("Hold to reapply changes")}
      confirmIcon={<CheckIcon />}
      onConfirm={typeof currentVersion === "number" && !details.tombstone ? () => void reapply() : undefined}
      loading={reapplying}
      cancelLabel={t("Reload current values")}
      cancelIcon={<ArrowClockwiseIcon />}
      onCancel={() => void reload()}
    >
      {typeof currentVersion === "number" ? (
        <p className="text-sm text-muted-foreground" role="status">
          {t("Current server version")}: {currentVersion}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}
