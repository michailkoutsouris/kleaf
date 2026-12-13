import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useAgentActivityToasts, useAttentionSync } from "@/hooks/use-notification-sources";
import { queryClient, rpcQueryKey } from "@/lib/query-client";
import type { AgentActivity, KleafDesktop } from "@/shared/desktop-contract";
import { appWrapper } from "@/test/render";
import { serveRpc } from "@/test/service";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));


describe("the attention sync", () => {
  it("records Needs attention once the reminders load and again only when they change", async () => {
    const reminders = { current: [] as Array<{ id: string }> };
    const service = serveRpc({ "reminders.listReminders": () => ({ reminders: reminders.current }), "notifications.syncAttention": { recorded: 0 } });
    const calls = (rpc: "reminders.listReminders" | "notifications.syncAttention") => service.sent(rpc).length;
    const refetch = () => act(() => queryClient.refetchQueries({ queryKey: rpcQueryKey("reminders.listReminders") }));

    renderHook(() => useAttentionSync(), { wrapper: appWrapper() });
    await waitFor(() => expect(calls("notifications.syncAttention")).toBe(1));

    // Read again with nothing changed: the same data, no new sync.
    await refetch();
    expect(calls("reminders.listReminders")).toBe(2);
    expect(calls("notifications.syncAttention")).toBe(1);

    reminders.current = [{ id: "x" }];
    await refetch();
    await waitFor(() => expect(calls("notifications.syncAttention")).toBe(2));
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
