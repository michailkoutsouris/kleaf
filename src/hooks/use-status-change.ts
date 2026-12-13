import { useCallback, useState } from "react";

import { useEventCallback } from "@/hooks/use-event-callback";
import { errorToast } from "@/lib/errors";
import { t } from "@/lib/i18n";
import { toast, type ToastAction } from "@/lib/toast";
import type { Vocabulary } from "@/lib/vocabulary";
import { statusesOutOfReach, statusMove, type StatusMachine } from "@/shared/vocabulary";

type Done = { title: string; description: string; actions?: ToastAction[] };

/**
 * A table's row status menu and the one runner behind it. The status machine
 * decides what a pick takes: a plain status change runs `save`, a status a
 * dedicated action reaches runs that action's handler from `actions` (keyed by
 * the machine's action name), and anything else is shown disabled. Without a
 * machine every status is a plain change.
 *
 * An action handler that returns a promise is awaited and confirmed like a
 * save; one that returns nothing has opened its own dialog, which confirms.
 * `act` runs any other row action (convert, complete) the same way: the row
 * is busy (`actingId`) while it runs, then a confirmation or an error toast.
 */
export function useStatusChange<Row, S extends string>({
  rowId,
  status,
  vocabulary,
  machine,
  save,
  actions = {},
  saved,
  failed = "Couldn't save changes",
}: {
  rowId: (row: Row) => string;
  /** The row's status; a stable function (declared outside the component), as the menu is memoised on it. */
  status: (row: Row) => S;
  vocabulary: Vocabulary<S>;
  machine?: StatusMachine<S>;
  save: (row: Row, next: S) => Promise<unknown>;
  actions?: Readonly<Partial<Record<string, (row: Row) => Promise<unknown> | void>>>;
  /** The confirmation of a saved change. */
  saved: (row: Row) => Done;
  /** The error toast's title (an English key). */
  failed?: string;
}) {
  const [actingId, setActingId] = useState<string | null>(null);

  const act = useEventCallback(async (row: Row, work: () => Promise<unknown>, done: Done = saved(row)) => {
    setActingId(rowId(row));
    try {
      await work();
      toast(done);
    } catch (error) {
      errorToast(t(failed), error);
    } finally {
      setActingId(null);
    }
  });

  const change = useEventCallback(async (row: Row, next: S) => {
    const move = machine ? statusMove(machine, status(row), next) : status(row) === next ? "same" : "move";
    if (move === "move") return act(row, () => save(row, next));
    if (move !== "action" || !machine) return;
    const handler = actions[machine.actions[next] ?? ""];
    const running = handler?.(row);
    if (running) await act(row, () => running);
  });

  // The menu changes with the actions offered, not with each render's handlers.
  const actionNames = Object.keys(actions).join();
  const options = useCallback(
    (row: Row) =>
      vocabulary.options(machine ? statusesOutOfReach(machine, vocabulary.values, status(row), actionNames.split(",")) : []),
    [vocabulary, machine, status, actionNames],
  );

  return { actingId, options, change, act };
}
