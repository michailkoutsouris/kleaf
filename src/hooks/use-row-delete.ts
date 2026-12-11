import { useEffect, useState } from "react";

import { errorText } from "@/lib/errors";
import { toast } from "@/lib/toast";
import { t } from "@/lib/i18n";
import { toastLinks } from "@/lib/toast-actions";

interface RowDeleteOptions<T> {
  /** The row's id in the table (`getRowId`); a record's publicId unless said otherwise. */
  rowId?: (row: T) => string;
  /** What the dialog and the toast call the row. */
  name?: (row: T) => string;
  /** A guarded entity: the dialog asks the server what depends on the row first. */
  entityType?: string;
}

const publicIdOf = (row: unknown) => String((row as { publicId?: string }).publicId);

/**
 * A list row's delete, as the list recipe wants it: ask, then on confirm the
 * row steps back at once (`pendingRowIds`) and leaves when the list is read
 * again (`rows`, the list the table shows); a refusal brings it back and
 * says the server's reason. Spread `dialogProps` into DeleteConfirmDialog
 * beside its title.
 */
export function useRowDelete<T>(
  rows: readonly T[],
  remove: (row: T, options: { cascade: boolean }) => Promise<unknown>,
  { rowId = publicIdOf, name, entityType }: RowDeleteOptions<T> = {},
) {
  const [pending, setPending] = useState<T | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());
  // The list read again: a removed row is gone, and one brought back from History is not dimmed.
  useEffect(() => setPendingRowIds(new Set()), [rows]);

  const confirm = async (options: { cascade: boolean }) => {
    if (!pending) return;
    setDeleting(true);
    setPendingRowIds(new Set([rowId(pending)]));
    try {
      await remove(pending, options);
      toast({
        title: t("Deleted"),
        description: name?.(pending) ?? t("The item has been removed."),
        actions: [toastLinks.history()],
      });
      setPending(null);
    } catch (error) {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete"),
        // A blocked delete names what still uses the row (errorText reads its DELETE_BLOCKED analysis).
        description: errorText(error, "Failed to delete"),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const cancel = () => {
    // A delete on its way keeps its dialog until the answer comes.
    if (!deleting) setPending(null);
  };

  return {
    pending,
    ask: setPending,
    pendingRowIds,
    dialogProps: {
      open: pending !== null,
      onCancel: cancel,
      onConfirm: confirm,
      isLoading: deleting,
      itemName: pending === null ? undefined : name?.(pending),
      entityType,
      entityId: pending !== null && entityType ? rowId(pending) : undefined,
    },
  };
}
