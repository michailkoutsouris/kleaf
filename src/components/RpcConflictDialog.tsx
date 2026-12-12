import { useEffect, useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CheckIcon, ArrowClockwiseIcon } from "@/components/ui/phosphor-icons";
import { errorToast } from "@/lib/errors";
import { labelValue, t } from "@/lib/i18n";
import { refreshAfterChange } from "@/lib/query-client";
import { onVersionConflict, rpcMutation, type VersionConflict } from "@/lib/rpc-client";

export function RpcConflictDialog() {
  const [conflict, setConflict] = useState<VersionConflict | null>(null);
  const [reapplying, setReapplying] = useState(false);

  useEffect(() => onVersionConflict(setConflict), []);

  // Null when the record is gone: there is nothing to reapply the changes to.
  const currentVersion = conflict?.details.currentVersion ?? null;

  const reload = () => {
    refreshAfterChange("records");
    setConflict(null);
  };

  const reapply = async (at: number) => {
    if (!conflict) return;
    setReapplying(true);
    try {
      await rpcMutation(conflict.rpcName, { ...conflict.draft, expectedVersion: at });
      setConflict(null);
    } catch (error) {
      errorToast(t("Record changed"), error);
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
      title={t("Record changed")}
      description={t("This record changed elsewhere. Your unsaved changes were kept for review.")}
      confirmLabel={t("Hold to reapply changes")}
      confirmIcon={<CheckIcon />}
      onConfirm={currentVersion !== null ? () => void reapply(currentVersion) : undefined}
      loading={reapplying}
      cancelLabel={t("Reload current values")}
      cancelIcon={<ArrowClockwiseIcon />}
      onCancel={reload}
    >
      {currentVersion !== null ? (
        <p className="text-sm text-muted-foreground" role="status">
          {labelValue(t("Current version"), currentVersion)}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}
