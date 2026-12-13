import { createElement, useCallback, useState } from "react";

import { VersionConflictDialog } from "@/components/VersionConflictDialog";
import { codedError, errorToast } from "@/lib/errors";
import { t } from "@/lib/i18n";
import { toast, type ToastAction } from "@/lib/toast";
import type { DesktopReply } from "@/shared/desktop-contract";
import type { VersionConflictDetails } from "@/shared/errors";

/** What the confirmation says; "Changes saved" by default. */
export type SaveDone<T = unknown> = {
  title?: string;
  description?: string;
  actions?: ToastAction[];
  /** Custom failure toast title; "Couldn't save changes" by default. */
  errorTitle?: string;
  /** Optional failure fallback key passed to `errorToast`. */
  errorFallback?: string;
  /** Pass true when `write` already shows its own confirmation toast (e.g. recordSavedToast). */
  silent?: boolean;
  /** Runs after `write` succeeds, on the first try or after a VERSION_CONFLICT reapply. */
  onSaved?: (result: T) => void;
  /** Runs after refreshing records when the person chooses "Reload current values" on a conflict. */
  onReload?: () => void;
};

type SaveWrite<T = unknown> = (atVersion?: number) => Promise<T>;

type PendingConflict = {
  details: VersionConflictDetails;
  write: SaveWrite<any>;
  done: SaveDone<any>;
};

const EMPTY_CONFLICT: VersionConflictDetails = { expectedVersion: null, currentVersion: null, current: null };

const isDesktopReply = (value: unknown): value is DesktopReply =>
  typeof value === "object" && value !== null && "status" in value && "body" in value && typeof value.status === "number";

/**
 * The one save path for a settings control or edit dialog: `save(write, done)`
 * runs `write(atVersion)` (`undefined` on the first try, the server's
 * `currentVersion` on reapply), then toasts "Changes saved" (unless `done.silent`)
 * and runs `done.onSaved`. On `VERSION_CONFLICT` it opens `conflictDialog`
 * instead of toasting, offering Reload or Reapply through the caller's own save
 * pipeline; on any other failure it shows `errorToast`.
 */
export function useSave() {
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<PendingConflict | null>(null);

  const run = useCallback(async <T,>(write: SaveWrite<T>, done: SaveDone<T>, atVersion?: number): Promise<boolean> => {
    setSaving(true);
    try {
      const reply = await write(atVersion);
      if (isDesktopReply(reply) && reply.status !== 200) {
        setPending(null);
        errorToast(done.errorTitle ?? t("Couldn't save changes"), reply.body, done.errorFallback);
        return false;
      }
      setPending(null);
      if (!done.silent) {
        toast({ title: done.title ?? t("Changes saved"), description: done.description, actions: done.actions });
      }
      done.onSaved?.(reply);
      return true;
    } catch (error) {
      const conflict = codedError(error, "VERSION_CONFLICT");
      if (conflict) {
        setPending({ details: conflict.details ?? EMPTY_CONFLICT, write, done });
        return false;
      }
      setPending(null);
      errorToast(done.errorTitle ?? t("Couldn't save changes"), error, done.errorFallback);
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  const save = useCallback(<T,>(write: SaveWrite<T>, done: SaveDone<T> = {}) => run(write, done), [run]);

  const conflictDialog = createElement(VersionConflictDialog, {
    conflict: pending?.details ?? null,
    reapplying: saving,
    onClose: () => setPending(null),
    onReload: () => {
      const reload = pending?.done.onReload;
      setPending(null);
      reload?.();
    },
    onReapply: pending
      ? (version: number) => {
          void run(pending.write, pending.done, version);
        }
      : undefined,
  });

  return { saving, save, conflictDialog };
}
