// One OS notification per app start (spec story 111): after the first unlock,
// how many records the dashboard's Needs attention list holds, and none when
// it is empty. Later unlocks in the same run stay quiet. The notification is
// the operating system's own: nothing leaves the computer.

import type { Translate } from "../src/shared/i18n-core";

/** The notification's text, through the main process's `t`. */
export const attentionText = (count: number, t: Translate) =>
  count === 1 ? t("1 item needs attention") : t("{{count}} items need attention", { count });

export function createAttentionNotice({ count, show }: { count: () => Promise<number>; show: (count: number) => void }) {
  let unlockedOnce = false;
  return {
    async afterUnlock() {
      if (unlockedOnce) return;
      unlockedOnce = true;
      // A courtesy notification nobody asked for: when the count can't be read, none shows and the log keeps why.
      const total = await count().catch((error: unknown) => {
        console.error("[desktop] the attention count could not be read:", error);
        return 0;
      });
      if (total > 0) show(total);
    },
  };
}
