import { useCallback, useMemo, useState } from "react";

/** A document line being edited, with the stable key React and its field names use. */
export type LineRow<L> = L & { key: string };

let keySeed = 0;
const keyed = <L>(line: L): LineRow<L> => ({ ...line, key: `line-${++keySeed}` });

/**
 * The lines a document dialog edits (sale, quote, repair order, purchase
 * order). Each row has its own key, so removing a middle line never hands its
 * picker, focus or errors to the next one. `keepOne` (the default) keeps one
 * blank line to fill: a reset with no lines and removing the last one both
 * leave it. A purchase order adds lines by picking, so it starts empty.
 */
export function useLineRows<L extends object>(blank: () => L, { keepOne = true }: { keepOne?: boolean } = {}) {
  const [rows, setRows] = useState<LineRow<L>[]>(() => (keepOne ? [keyed(blank())] : []));

  const reset = useCallback(
    (lines: L[]) => setRows(lines.length > 0 || !keepOne ? lines.map(keyed) : [keyed(blank())]),
    [blank, keepOne],
  );
  const add = useCallback((line?: L) => setRows((current) => [...current, keyed(line ?? blank())]), [blank]);
  const update = useCallback(
    (index: number, patch: Partial<L>) =>
      setRows((current) => current.map((row, at) => (at === index ? { ...row, ...patch } : row))),
    [],
  );
  const remove = useCallback(
    (index: number) =>
      setRows((current) => {
        const left = current.filter((_, at) => at !== index);
        return left.length === 0 && keepOne ? [keyed(blank())] : left;
      }),
    [blank, keepOne],
  );
  /**
   * Puts a line in the first row `isEmpty` says is unfilled, or adds it (a
   * quick-added item). `line` may build on that row (undefined when added).
   */
  const fill = useCallback(
    (line: L | ((row: L | undefined) => L), isEmpty: (row: L) => boolean) =>
      setRows((current) => {
        const at = current.findIndex(isEmpty);
        const make = (row: L | undefined) => (typeof line === "function" ? line(row) : line);
        return at < 0
          ? [...current, keyed(make(undefined))]
          : current.map((row, index) => (index === at ? { ...make(row), key: row.key } : row));
      }),
    [],
  );

  return useMemo(() => ({ rows, reset, add, update, remove, fill }), [rows, reset, add, update, remove, fill]);
}
