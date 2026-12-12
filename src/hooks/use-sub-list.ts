import { useState } from "react";
import { useFormFill } from "@/components/ui/field";
import { errorToast } from "@/lib/errors";
import { t } from "@/lib/i18n";

/**
 * The rows of a list edited in place inside a record's dialog (a catalog
 * item's components, a bundle's items). Each row saves itself: picking adds
 * one, a field saves its row when it is left, and a row is removed by holding
 * its button. A failed save reloads the list, so what is shown is what was saved.
 */
export function useSubList<R extends { id?: string }, D = Partial<R>>({
  saved,
  save,
  remove,
  reload,
  recompute = (row) => row,
}: {
  /** The rows as the service last read them. */
  saved: R[] | undefined;
  /** Adds a picked row (a draft) or saves an edited one; resolves to the row as saved. */
  save: (row: R | D) => Promise<R>;
  remove: (row: R) => Promise<unknown>;
  reload: () => void;
  /** What a row shows that follows from its fields (a component's total cost). */
  recompute?: (row: R) => R;
}) {
  const [rows, setRows] = useState<R[]>([]);
  useFormFill(true, [saved], () => setRows(saved ?? []));
  const [busy, setBusy] = useState(false);

  const upsert = (row: R) =>
    setRows((current) => (current.some((existing) => existing.id === row.id) ? current.map((existing) => (existing.id === row.id ? row : existing)) : [...current, row]));

  const run = async (work: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      errorToast(failure, error);
      reload();
    } finally {
      setBusy(false);
    }
  };

  return {
    rows,
    busy,
    add: (draft: D) => run(async () => upsert(await save(draft)), t("Couldn't save changes")),
    /** Typing changes the row; leaving the field saves it (one write, not one per keystroke). */
    edit: (row: R, patch: Partial<R>) =>
      setRows((current) => current.map((existing) => (existing.id === row.id ? recompute({ ...existing, ...patch }) : existing))),
    commit: async (row: R) => {
      try {
        upsert(await save(row));
      } catch (error) {
        errorToast(t("Couldn't save changes"), error);
        reload();
      }
    },
    remove: (row: R) =>
      run(async () => {
        await remove(row);
        setRows((current) => current.filter((existing) => existing.id !== row.id));
      }, t("Couldn't delete")),
  };
}
