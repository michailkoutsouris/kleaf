import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { RpcConflictDialog } from "@/components/RpcConflictDialog";
import { queryClient } from "@/lib/query-client";
import { RpcError } from "@/lib/rpc-client";
import { rpcQueryKey } from "@/lib/rpc-hooks";
import { setLanguage } from "@/lib/i18n";

afterEach(() => queryClient.clear());

describe("RpcConflictDialog", () => {
  it("reloads the current values when the conflicting write came from the one unnamed scope", async () => {
    setLanguage("en");
    const key = rpcQueryKey("customers.listCustomers", null, {});
    queryClient.setQueryData(key, []);
    render(<RpcConflictDialog />);

    act(() => {
      window.dispatchEvent(
        new CustomEvent("korvin:version-conflict", {
          detail: {
            rpcName: "customers.upsertCustomer",
            draft: { fullName: "Maria Example" },
            error: new RpcError({ status: 409, code: "VERSION_CONFLICT", message: "changed" }),
            organizationId: null,
          },
        }),
      );
    });
    await userEvent.click(await screen.findByRole("button", { name: /Reload current values/ }));

    await waitFor(() => expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true));
  });
});
