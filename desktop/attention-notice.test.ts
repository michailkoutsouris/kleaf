import { describe, expect, it, vi } from "vitest";

import { attentionText, createAttentionNotice } from "./attention-notice";
import { interpolate, type Translate } from "../src/shared/i18n-core";
import { message } from "./messages";

describe("the attention notice", () => {
  it("shows once per app start, after the first unlock, with how many records need attention", async () => {
    const show = vi.fn();
    const count = vi.fn(async () => 3);
    const notice = createAttentionNotice({ count, show });

    await notice.afterUnlock();
    await notice.afterUnlock(); // locked and unlocked again in the same run
    await notice.afterUnlock();

    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith(3);
    expect(count).toHaveBeenCalledTimes(1);
  });

  it("shows nothing when nothing needs attention at the first unlock, nor at a later one", async () => {
    const show = vi.fn();
    const counts = [0, 5];
    const notice = createAttentionNotice({ count: async () => counts.shift()!, show });

    await notice.afterUnlock();
    await notice.afterUnlock();

    expect(show).not.toHaveBeenCalled();
  });

  it("shows nothing when the list can't be read", async () => {
    const show = vi.fn();
    const notice = createAttentionNotice({ count: async () => Promise.reject(new Error("locked")), show });

    await notice.afterUnlock();

    expect(show).not.toHaveBeenCalled();
  });

  it("says how many items need attention", () => {
    const english: Translate = (key, params) => interpolate(key, params);
    expect(attentionText(1, english)).toBe("1 item needs attention");
    expect(attentionText(4, english)).toBe("4 items need attention");
    expect(attentionText(4, (key, params) => message("el", key, params))).toBe("4 εγγραφές χρειάζονται προσοχή");
  });
});
