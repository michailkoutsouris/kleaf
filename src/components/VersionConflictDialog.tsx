import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SidecarLayoutReset } from "@/components/ui/dialog-sidecar";
import { ArrowClockwiseIcon, CheckIcon } from "@/components/ui/phosphor-icons";
import { labelValue, t } from "@/lib/i18n";
import { refreshAfterChange } from "@/lib/query-client";
import type { VersionConflictDetails } from "@/shared/errors";

interface VersionConflictDialogProps {
  /** The conflicting record's current version details, or null when closed. */
  conflict: VersionConflictDetails | null;
  reapplying?: boolean;
  onClose: () => void;
  /** Called after refreshing records when the person chooses to reload instead of reapplying. */
  onReload: () => void;
  /** Re-runs the caller's own save pipeline at the server's current version. */
  onReapply?: (currentVersion: number) => void;
}

export function VersionConflictDialog({
  conflict,
  reapplying = false,
  onClose,
  onReload,
  onReapply,
}: VersionConflictDialogProps) {
  // Null or deleted elsewhere: there is nothing live to reapply the changes onto.
  const currentVersion = conflict?.currentVersion ?? null;
  const canReapply = currentVersion !== null && conflict?.current?.deletedAt == null && Boolean(onReapply);

  const reload = () => {
    refreshAfterChange("records");
    onReload();
  };

  return (
    // A form in a quick-add pane renders this too: there it is still a confirmation of its own, not a pane.
    <SidecarLayoutReset>
    <ConfirmDialog
      open={Boolean(conflict)}
      onClose={onClose}
      // xl: the Greek footer labels ("Επαναφόρτωση τρεχουσών τιμών") need the
      // extra column width to sit comfortably.
      size="xl"
      title={t("Record changed")}
      description={t("This record changed elsewhere. Your unsaved changes were kept for review.")}
      confirmLabel={t("Hold to reapply changes")}
      confirmIcon={<CheckIcon />}
      onConfirm={canReapply ? () => onReapply!(currentVersion!) : undefined}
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
    </SidecarLayoutReset>
  );
}
