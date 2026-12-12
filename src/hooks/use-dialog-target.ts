import { useCallback, useMemo, useState } from "react";

/**
 * What a page's dialog is open on: a new record or the record being edited
 * (or what seeds a new one, such as a template). One state per dialog, never
 * an open flag beside an editing record. `close` keeps the record, so the
 * dialog's title and fields do not flip to "new" while it animates out.
 */
export function useDialogTarget<T>() {
  const [state, setState] = useState<{ open: boolean; record?: T }>({ open: false });
  const openNew = useCallback(() => setState({ open: true }), []);
  const openEdit = useCallback((record: T) => setState({ open: true, record }), []);
  const close = useCallback(() => setState((current) => ({ ...current, open: false })), []);
  return useMemo(
    () => ({ open: state.open, record: state.record, openNew, openEdit, close }),
    [state, openNew, openEdit, close],
  );
}
