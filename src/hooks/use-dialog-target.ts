import { useCallback, useMemo, useState } from "react";

/**
 * What a page's dialog is open on: nothing (closed), a new record, or the
 * record being edited. One state per dialog, never an open flag beside an
 * editing record: `open` is `target !== null`, `record` the edited one.
 */
export function useDialogTarget<T>() {
  const [target, setTarget] = useState<T | "new" | null>(null);
  const openNew = useCallback(() => setTarget("new"), []);
  const openEdit = useCallback((record: T) => setTarget(() => record), []);
  const close = useCallback(() => setTarget(null), []);
  return useMemo(
    () => ({
      open: target !== null,
      /** The record being edited; undefined for a new one or while closed. */
      record: target === null || target === "new" ? undefined : target,
      openNew,
      openEdit,
      close,
    }),
    [target, openNew, openEdit, close],
  );
}
