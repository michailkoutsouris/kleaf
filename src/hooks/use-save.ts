import { useCallback, useState } from "react";

import { desktopErrorText } from "@/lib/desktop";
import { t } from "@/lib/i18n";
import { toast, type ToastAction } from "@/lib/toast";
import type { DesktopReply } from "@/shared/desktop-contract";

/** What the confirmation says; "Changes saved" by default. */
export type SaveDone = { title?: string; description?: string; actions?: ToastAction[] };

const isDesktopReply = (value: unknown): value is DesktopReply =>
  typeof value === "object" && value !== null && "status" in value && "body" in value && typeof value.status === "number";

/**
 * The one save path of a settings control: `save(write, done)` runs the write,
 * then toasts "Changes saved" (or `done`) or "Couldn't save changes" with the
 * reason, and resolves to whether it saved. `write` is an RPC write (a throw is
 * the failure) or a desktop shell call (a reply whose status is not 200 is).
 * `saving` is true while a write runs.
 */
export function useSave() {
  const [saving, setSaving] = useState(false);
  const save = useCallback(async (write: () => Promise<unknown>, done: SaveDone = {}): Promise<boolean> => {
    setSaving(true);
    try {
      const reply = await write();
      if (isDesktopReply(reply) && reply.status !== 200) {
        toast({ title: t("Couldn't save changes"), description: desktopErrorText(reply.body), variant: "destructive" });
        return false;
      }
      toast({ title: done.title ?? t("Changes saved"), description: done.description, actions: done.actions });
      return true;
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
      return false;
    } finally {
      setSaving(false);
    }
  }, []);
  return { saving, save };
}
