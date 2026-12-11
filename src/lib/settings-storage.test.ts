import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutation = vi.hoisted(() => vi.fn());
const rpcQuery = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rpc-client", () => ({ rpcMutation, rpcQuery }));

import { queryClient } from "@/lib/query-client";
import { saveDocumentSeries } from "@/lib/settings-storage";

beforeEach(() => {
  queryClient.clear();
  rpcQuery.mockReset().mockResolvedValue({ version: 3 });
  rpcMutation.mockReset().mockImplementation(async (_rpc: string, args: { expectedVersion: number }) => ({
    version: args.expectedVersion + 1,
  }));
});

describe("settings writes", () => {
  it("chains two document series saves: the second names the version the first saved", async () => {
    const { version } = await saveDocumentSeries({ kind: "invoice", prefix: "A", yearlyReset: false });
    await saveDocumentSeries({ kind: "quote", prefix: "Q", yearlyReset: true }, version);

    // The first reads the shown version; the second does not wait for the cache to catch up.
    expect(rpcMutation.mock.calls.map(([, args]) => args.expectedVersion)).toEqual([3, 4]);
  });
});
