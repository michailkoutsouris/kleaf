import { useEffect, useState, type ReactNode } from "react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { WarningIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { ErrorState } from "@/components/ui/state";
import { errorText } from "@/lib/errors";
import { rpcQuery } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";
import { t } from "@/lib/i18n";

interface DeleteBlocker {
  key: string;
  label: string;
  kind: "cascade" | "manual";
  count: number;
}
interface DeleteAnalysis {
  entityType: string;
  publicId: string;
  blockers: DeleteBlocker[];
  cascadeable: DeleteBlocker[];
  manual: DeleteBlocker[];
  canDelete: boolean;
  canCascade: boolean;
}

interface DeleteConfirmDialogProps {
  open: boolean;
  title: string;
  /** Deletes are reversible from History, which is what it says unless told otherwise. */
  description?: string;
  itemName?: ReactNode;
  /** `cascade` is true only when the user confirms removing operational
   *  dependents alongside the entity. Plain (non-guarded) callers get false. */
  onConfirm: (opts: { cascade: boolean }) => void;
  onCancel: () => void;
  isLoading?: boolean;
  holdLabel?: string;
  loadingButtonText?: string;
  /** When set (with `entityId`), the dialog dry-runs the delete server-side and
   *  blocks/cascades based on dependents instead of optimistic-then-revert. */
  entityType?: string;
  entityId?: string;
}

const sumCount = (rows: DeleteBlocker[]) =>
  rows.reduce((n, b) => n + b.count, 0);

const DeleteConfirmDialog = ({
  open,
  title,
  description = t("You can undo this from History."),
  itemName,
  onConfirm,
  onCancel,
  isLoading = false,
  holdLabel,
  loadingButtonText,
  entityType,
  entityId,
}: DeleteConfirmDialogProps) => {
  const guarded = Boolean(entityType && entityId);
  const [analysis, setAnalysis] = useState<DeleteAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  // Why the dependents could not be read; the delete waits for a retry rather than guessing.
  const [failure, setFailure] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setAnalysis(null);
    setFailure(null);
    if (!open || !guarded) {
      setAnalyzing(false);
      return;
    }
    let cancelled = false;
    setAnalyzing(true);
    rpcQuery<DeleteAnalysis>(api.entities.deleteAnalyze, {
      entityType,
      id: entityId,
    })
      .then((res) => {
        if (!cancelled) setAnalysis(res);
      }, (error: unknown) => {
        if (!cancelled) setFailure(error);
      })
      .finally(() => {
        if (!cancelled) setAnalyzing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, guarded, entityType, entityId, attempt]);

  const manual = analysis?.manual ?? [];
  const cascadeable = analysis?.cascadeable ?? [];
  const hasManual = manual.length > 0;
  const hasCascade = cascadeable.length > 0;
  const cascadeTotal = sumCount(cascadeable);
  const busy = isLoading || analyzing;

  // The label says what the button will do; while it checks or deletes, only its icon turns into the spinner.
  const actionLabel = hasCascade
    ? cascadeTotal === 1
      ? t("Hold to delete + 1 dependent")
      : t("Hold to delete + {{count}} dependents", { count: cascadeTotal })
    : holdLabel ?? t("Hold to delete");

  return (
    <ConfirmDialog
      open={open}
      onClose={onCancel}
      title={title}
      description={hasManual ? t("This record is still referenced by other records.") : description}
      destructive
      confirmLabel={actionLabel}
      confirmIcon={<TrashIcon />}
      onConfirm={hasManual || failure != null ? undefined : () => onConfirm({ cascade: hasCascade })}
      loading={busy}
      cancelDisabled={isLoading}
      loadingLabel={analyzing ? t("Loading…") : loadingButtonText ?? t("Deleting")}
      cancelLabel={hasManual ? t("Close") : t("Cancel")}
    >
      {itemName ? (
        <div className="text-sm font-medium text-foreground">{itemName}</div>
      ) : null}

      {failure != null ? <ErrorState message={errorText(failure)} onRetry={() => setAttempt((n) => n + 1)} /> : null}

      {hasManual ? (
        <Alert tone="warning" role="note">
          <WarningIcon />
          <AlertTitle>{t("Resolve these first — they can't be removed automatically")}</AlertTitle>
          <ul className="space-y-0.5 text-foreground">
            {manual.map((b) => (
              <li key={b.key} className="list-disc">
                {b.count} × {t(b.label)}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {hasCascade ? (
        <div className="space-y-1.5 text-sm">
          <div className="font-medium text-foreground">
            {hasManual
              ? t("These would also be removed:")
              : t("Deleting this will also remove:")}
          </div>
          <ul className="space-y-0.5 pl-5 text-foreground">
            {cascadeable.map((b) => (
              <li key={b.key} className="list-disc">
                {b.count} × {t(b.label)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </ConfirmDialog>
  );
};

export default DeleteConfirmDialog;
