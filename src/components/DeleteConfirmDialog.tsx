import { useEffect, useState, type ReactNode } from "react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { WarningIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { ErrorState } from "@/components/ui/state";
import { errorText } from "@/lib/errors";
import { rpcQuery } from "@/lib/rpc-client";
import { api, type RpcResult } from "@/lib/rpc-api";
import { DependentsList } from "@/components/DependentsList";
import { t } from "@/lib/i18n";

type DeleteAnalysis = RpcResult<"entities.deleteAnalyze">;

interface DeleteConfirmDialogProps {
  open: boolean;
  title: string;
  /** What the History sentence cannot say (what stays behind); it reads before that sentence. */
  detail?: string;
  /** The whole text, for a delete History cannot undo; by default a delete says it can be undone from History. */
  description?: string;
  itemName?: ReactNode;
  /** `cascade` is true only when the user confirms removing operational
   *  dependents alongside the entity. Plain (non-guarded) callers get false. */
  onConfirm: (opts: { cascade: boolean }) => void;
  onCancel: () => void;
  isLoading?: boolean;
  holdLabel?: string;
  /** The record's public id: the dialog dry-runs the delete in the service and
   *  blocks or cascades based on the dependents it finds. */
  entityId?: string;
}

const sumCount = (rows: DeleteAnalysis["cascadeable"]) =>
  rows.reduce((n, b) => n + b.count, 0);

const DeleteConfirmDialog = ({
  open,
  title,
  detail,
  description = [detail, t("You can undo this from History.")].filter(Boolean).join(" "),
  itemName,
  onConfirm,
  onCancel,
  isLoading = false,
  holdLabel,
  entityId,
}: DeleteConfirmDialogProps) => {
  const [analysis, setAnalysis] = useState<DeleteAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  // Why the dependents could not be read; the delete waits for a retry rather than guessing.
  const [failure, setFailure] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setAnalysis(null);
    setFailure(null);
    if (!open || !entityId) {
      setAnalyzing(false);
      return;
    }
    let cancelled = false;
    setAnalyzing(true);
    rpcQuery(api.entities.deleteAnalyze, { id: entityId })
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
  }, [open, entityId, attempt]);

  const manual = analysis?.manual ?? [];
  const cascadeable = analysis?.cascadeable ?? [];
  const hasManual = manual.length > 0;
  const hasCascade = cascadeable.length > 0;
  const cascadeTotal = sumCount(cascadeable);
  const busy = isLoading || analyzing;

  // The label says what the button will do; while it checks or deletes, only its icon turns into the spinner.
  const actionLabel = hasCascade
    ? t("Hold to delete + {{count}} dependents", { count: cascadeTotal })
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
      loadingLabel={analyzing ? t("Loading…") : t("Deleting")}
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
          <DependentsList rows={manual} />
        </Alert>
      ) : null}

      {hasCascade ? (
        <div className="space-y-1.5 text-sm">
          <div className="font-medium text-foreground">
            {hasManual
              ? t("These would also be removed:")
              : t("Deleting this will also remove:")}
          </div>
          <DependentsList rows={cascadeable} />
        </div>
      ) : null}
    </ConfirmDialog>
  );
};

export default DeleteConfirmDialog;
