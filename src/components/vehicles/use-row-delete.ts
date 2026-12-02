import { useState } from "react";

import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";

/**
 * A table row's delete, as the list recipe wants it: ask, then on confirm the
 * row steps back at once (`pendingRowIds`) and leaves when the list is read
 * again; a refusal brings it back and says why.
 */
export function useRowDelete<T extends { publicId: string }>(
  remove: (row: T, options: { cascade: boolean }) => Promise<unknown>,
  onChanged?: () => void,
) {
  const { toast } = useToast();
  const [pending, setPending] = useState<T | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());

  const confirm = async (options: { cascade: boolean }) => {
    if (!pending) return;
    setDeleting(true);
    setPendingRowIds(new Set([pending.publicId]));
    try {
      await remove(pending, options);
      toast({ title: t("Deleted"), description: t("The item has been removed."), actions: [toastLinks.history()] });
      onChanged?.();
      setPending(null);
    } catch (error) {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete"),
        description: error instanceof Error ? error.message : t("Failed to delete"),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  return { pending, ask: setPending, cancel: () => setPending(null), confirm, deleting, pendingRowIds };
}
