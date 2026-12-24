import { statusMove, type StatusMachine } from "../../../src/shared/vocabulary";
import { HttpError, RpcError } from "../lib/rpc-error";

/**
 * Refuses a status change its machine does not allow as a plain change
 * (src/shared/vocabularies.ts): a status only a dedicated action reaches
 * (completing, invoicing, receiving, selling, returning) or a move out of a
 * final status. `from` is null for a new record. `record` names it in the error.
 */
export function assertStatusChange<S extends string>(
  machine: StatusMachine<S>,
  from: string | null,
  to: string,
  record: string,
): void {
  const move = statusMove(machine, from, to);
  if (move === "same" || move === "move") return;
  throw new RpcError({
    status: 409,
    code: "STATUS_CHANGE_REFUSED",
    message:
      move === "action"
        ? "A {{record}} becomes {{to}} only through its {{action}} action"
        : from === null
          ? "A new {{record}} cannot start as {{to}}"
          : "A {{record}} cannot move from {{from}} to {{to}}",
    params: { record, to, from: from ?? "", action: (move === "action" && machine.actions[to as S]) || "" },
    details: { record, from, to, allowed: from === null ? machine.starts : (machine.moves[from as S] ?? []) },
  });
}

/** Refuses an edit of a record its machine counts as closed (an invoiced or cancelled repair order, say). */
export function assertEditable<S extends string>(machine: StatusMachine<S>, status: string | null | undefined): void {
  if (status != null && machine.closed?.includes(status as S)) throw new HttpError(409, "This record is closed and cannot be edited");
}
