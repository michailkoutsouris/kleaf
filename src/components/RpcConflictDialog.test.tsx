import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RpcConflictDialog } from "@/components/RpcConflictDialog";
import { queryClient, rpcQueryKey } from "@/lib/query-client";
import { rpcMutation } from "@/lib/rpc-client";
import { setLanguage } from "@/lib/i18n";

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
});

describe("RpcConflictDialog", () => {
  it("opens on a write refused with VERSION_CONFLICT and reloads the current values", async () => {
    setLanguage("en");
    const key = rpcQueryKey("customers.listCustomers");
    queryClient.setQueryData(key, []);
    render(<RpcConflictDialog />);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: 409,
            code: "VERSION_CONFLICT",
            message: "The record changed since it was loaded.",
            details: { expectedVersion: 1, currentVersion: 2, current: { publicId: "CUS-1", version: 2, deletedAt: null } },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    await expect(rpcMutation("customers.upsertCustomer", { id: "CUS-1", fullName: "Maria Example" })).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
    });
    expect(await screen.findByText(/Current version/)).toHaveTextContent("2");
    await userEvent.click(screen.getByRole("button", { name: /Reload current values/ }));

    await waitFor(() => expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true));
  });
});
