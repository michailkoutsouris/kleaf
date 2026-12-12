import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { RpcConflictDialog } from "@/components/RpcConflictDialog";
import { queryClient, rpcQueryKey } from "@/lib/query-client";
import { rpcMutation } from "@/lib/rpc-client";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc } from "@/test/service";

describe("RpcConflictDialog", () => {
  it("opens on a write refused with VERSION_CONFLICT and reloads the current values", async () => {
    const key = rpcQueryKey("customers.listCustomers");
    queryClient.setQueryData(key, []);
    renderInApp(<RpcConflictDialog />);
    serveRpc({
      "customers.upsertCustomer": refusal("VERSION_CONFLICT", "The record changed since it was loaded.", 409, {
        details: { expectedVersion: 1, currentVersion: 2, current: { publicId: "CUS-1", version: 2, deletedAt: null } },
      }),
    });

    await expect(rpcMutation("customers.upsertCustomer", { id: "CUS-1", fullName: "Maria Example" })).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
    });
    expect(await screen.findByText(/Current version/)).toHaveTextContent("2");
    await userEvent.click(screen.getByRole("button", { name: /Reload current values/ }));

    await waitFor(() => expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true));
  });
});
