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
import { Button } from "@/components/ui/button";
import { AlertTriangle, Trash2, X } from "@/components/ui/phosphor-icons";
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
  /** Accepted for older callers; the button keeps its label while it works. */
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

  // The label says what the button will do; while it checks or deletes, only its icon turns into the spinner.
  const actionLabel = hasCascade
    ? `${t("Delete")} + ${cascadeTotal} ${
        cascadeTotal === 1 ? t("dependent") : t("dependents")
      }`
    : confirmButtonText || t("Delete");

  return (
    <AlertDialog open={open} onOpenChange={(isOpen) => !isOpen && onCancel()}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>
            {hasManual
              ? t("This record is still referenced by other records.")
              : description}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {itemName ? (
          <div className="text-sm font-medium text-foreground">{itemName}</div>
        ) : null}

        {hasManual ? (
          <div className="space-y-2 rounded-md border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-bg))] p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-[hsl(var(--warning-foreground))]">
              <AlertTriangle className="h-4 w-4 flex-shrink-0" />
              {t("Resolve these first — they can't be removed automatically")}
            </div>
            <ul className="space-y-0.5 pl-6 text-sm text-foreground">
              {manual.map((b) => (
                <li key={b.key} className="list-disc">
                  {b.count} × {t(b.label)}
                </li>
              ))}
            </ul>
          </div>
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

        <AlertDialogFooter>
          <AlertDialogCancel disabled={isLoading}>
            <X />
            {hasManual ? t("Close") : t("Cancel")}
          </AlertDialogCancel>
          {hasManual ? null : (
            <AlertDialogAction
              asChild
              variant="destructive"
              onClick={() => onConfirm({ cascade: hasCascade })}
            >
              <Button variant="destructive" loading={busy}>
                <Trash2 />
                {actionLabel}
              </Button>
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default DeleteConfirmDialog;
