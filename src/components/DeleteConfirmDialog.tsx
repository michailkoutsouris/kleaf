import { useEffect, useState, type ReactNode } from "react";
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
import {
  AlertTriangle,
  Loader2,
  Trash2,
  X,
} from "@/components/ui/phosphor-icons";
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
  description: string;
  itemName?: ReactNode;
  /** `cascade` is true only when the user confirms removing operational
   *  dependents alongside the entity. Plain (non-guarded) callers get false. */
  onConfirm: (opts: { cascade: boolean }) => void;
  onCancel: () => void;
  isLoading?: boolean;
  confirmButtonText?: string;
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
  description,
  itemName,
  onConfirm,
  onCancel,
  isLoading = false,
  confirmButtonText,
  loadingButtonText,
  entityType,
  entityId,
}: DeleteConfirmDialogProps) => {
  const guarded = Boolean(entityType && entityId);
  const [analysis, setAnalysis] = useState<DeleteAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => {
    if (!open || !guarded) {
      setAnalysis(null);
      setAnalyzing(false);
      return;
    }
    let cancelled = false;
    setAnalyzing(true);
    setAnalysis(null);
    rpcQuery<DeleteAnalysis>(api.entities.deleteAnalyze, {
      entityType,
      id: entityId,
    })
      .then((res) => {
        if (!cancelled) setAnalysis(res);
      })
      .catch(() => {
        // Analyze failed (offline / transient) — fall back to a plain confirm;
        // the server still guards the actual delete.
        if (!cancelled) setAnalysis(null);
      })
      .finally(() => {
        if (!cancelled) setAnalyzing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, guarded, entityType, entityId]);

  const manual = analysis?.manual ?? [];
  const cascadeable = analysis?.cascadeable ?? [];
  const hasManual = manual.length > 0;
  const hasCascade = cascadeable.length > 0;
  const cascadeTotal = sumCount(cascadeable);
  const busy = isLoading || analyzing;

  const actionLabel = isLoading
    ? loadingButtonText
      ? `${loadingButtonText}...`
      : `${t("Deleting")}...`
    : hasCascade
      ? `${t("Delete")} + ${cascadeTotal} ${
          cascadeTotal === 1 ? t("dependent") : t("dependents")
        }`
      : confirmButtonText || t("Delete");

  return (
    <AlertDialog open={open} onOpenChange={(isOpen) => !isOpen && onCancel()}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <div className="flex gap-4">
            <div className="flex-shrink-0">
              <AlertTriangle className="h-6 w-6 korvin-dialog-danger-icon" />
            </div>
            <div className="flex-1">
              <AlertDialogTitle>{title}</AlertDialogTitle>
              <AlertDialogDescription className="mt-2">
                {hasManual
                  ? t("This record is still referenced by other records.")
                  : description}
              </AlertDialogDescription>
              {itemName ? (
                <div className="mt-2 text-sm text-foreground">
                  {typeof itemName === "string" ? (
                    <strong>{itemName}</strong>
                  ) : (
                    itemName
                  )}
                </div>
              ) : null}

              {hasManual ? (
                <div className="mt-3 space-y-2 rounded-md border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-bg))] p-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-[hsl(var(--warning-foreground))]">
                    <AlertTriangle className="h-4 w-4 flex-shrink-0" />
                    {t(
                      "Resolve these first — they can't be removed automatically",
                    )}
                  </div>
                  <ul className="space-y-0.5 pl-6 text-sm text-foreground/90">
                    {manual.map((b) => (
                      <li key={b.key} className="list-disc">
                        {b.count} × {t(b.label)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {hasCascade ? (
                <div className="mt-3 space-y-1.5 rounded-md bg-secondary/40 px-3 py-2.5 text-sm">
                  <div className="font-medium text-foreground">
                    {hasManual
                      ? t("These would also be removed:")
                      : t("Deleting this will also remove:")}
                  </div>
                  <ul className="space-y-0.5 pl-5 text-foreground/90">
                    {cascadeable.map((b) => (
                      <li key={b.key} className="list-disc">
                        {b.count} × {t(b.label)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        </AlertDialogHeader>
        <AlertDialogFooter className="pt-1">
          <AlertDialogCancel disabled={isLoading}>
            <X className="h-4 w-4" />
            {hasManual ? t("Close") : t("Cancel")}
          </AlertDialogCancel>
          {hasManual ? null : (
            <AlertDialogAction
              onClick={() => onConfirm({ cascade: hasCascade })}
              disabled={busy}
              variant="destructive"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              {analyzing ? `${t("Checking")}...` : actionLabel}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default DeleteConfirmDialog;
