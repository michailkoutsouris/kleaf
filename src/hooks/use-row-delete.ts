import { useEffect, useState } from "react";

import { errorToast } from "@/lib/errors";
import { t } from "@/lib/i18n";
import { recordDeletedToast } from "@/lib/record-toasts";
import type { EntityType } from "@/shared/entity-types";

type RowDeleteOptions<T> = {
  /** The row's id in the table (`getRowId`); a record's publicId unless said otherwise. */
  rowId?: (row: T) => string;
  /** What the dialog and the toast call the row. */
  name?: (row: T) => string;
} & (
  | {
      /** The kind of record a row is, which the toast names. */
      kind: EntityType;
      /** The record's own kind column, when it names the row apart from `kind` (an expense). */
      recordKind?: string;
      /** Custom success notification when a row isn't always deleted (e.g. draft delete vs sent order cancel). */
      onDeleted?: (row: T) => void;
    }
  | {
      /** Custom success notification for a record outside History (no `EntityType`). */
      onDeleted: (row: T) => void;
      kind?: undefined;
      recordKind?: undefined;
    }
);

const publicIdOf = (row: unknown) => String((row as { publicId?: string }).publicId);

/**
 * A list row's delete, as the list recipe wants it: ask, then on confirm the
 * row steps back at once (`pendingRowIds`) and leaves when the list is read
 * again (`rows`, the list the table shows); a refusal brings it back and
 * says the service's reason. The dialog first asks the service what depends
 * on the row, so `remove` gets `cascade` when the user agreed to take the
 * dependents too. Spread `dialogProps` into DeleteConfirmDialog beside its
 * title. A record deleted from its own dialog passes `null` for `rows`: there
 * is no list row to step back.
 */
export function useRowDelete<T>(
  rows: readonly T[] | null,
  remove: (row: T, options: { cascade: boolean }) => Promise<unknown>,
  { kind, rowId = publicIdOf, name, recordKind, onDeleted }: RowDeleteOptions<T>,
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
      if (onDeleted) onDeleted(pending);
      else if (kind) recordDeletedToast(kind, name?.(pending), recordKind);
      setPending(null);
    } catch (error) {
      setPendingRowIds(new Set());
      // A blocked delete names what still uses the row (errorText reads its DELETE_BLOCKED analysis).
      errorToast(t("Couldn't delete"), error);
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
      entityId: pending === null ? undefined : rowId(pending),
    },
  };
}
