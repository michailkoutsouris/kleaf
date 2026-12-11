import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useAgentActivityToasts, useAttentionSync } from "@/hooks/use-notification-sources";
import type { AgentActivity, KleafDesktop } from "@/shared/desktop-contract";

const reminders = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: reminders.data }) }));
const storage = vi.hoisted(() => ({ syncAttentionNotifications: vi.fn(async () => ({ recorded: 0 })) }));
vi.mock("@/lib/notifications-storage", () => storage);
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

describe("the attention sync", () => {
  it("records Needs attention once the reminders load and again only when they change", () => {
    const { rerender } = renderHook(() => useAttentionSync());
    expect(storage.syncAttentionNotifications).not.toHaveBeenCalled();
    reminders.data = { reminders: [] };
    rerender();
    rerender();
    expect(storage.syncAttentionNotifications).toHaveBeenCalledTimes(1);
    reminders.data = { reminders: [{ id: "x" }] };
    rerender();
    expect(storage.syncAttentionNotifications).toHaveBeenCalledTimes(2);
  });
});

describe("agent activity", () => {
  it("turns what an agent changed into a toast that History keeps once", () => {
    let deliver: (activity: AgentActivity) => void = () => {};
    const bridge = {
      onAgentActivity: (callback: typeof deliver) => {
        deliver = callback;
        return () => {};
      },
    } as unknown as KleafDesktop;
    renderHook(() => useAgentActivityToasts(bridge));
    deliver({ agent: "Codex", changes: [{ id: "ACT-1", action: "create", entityType: "customer", entityLabel: "Maria" }] });
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Codex made a change", history: { source: "toast", dedupeKey: "agent:ACT-1" } }),
    );
  });

  it("listens to nothing in a browser window", () => {
    expect(() => renderHook(() => useAgentActivityToasts(undefined))).not.toThrow();
  });
});
