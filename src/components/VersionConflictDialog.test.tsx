import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { useSave } from "@/hooks/use-save";
import { queryClient, rpcQueryKey } from "@/lib/query-client";
import { rpcMutation } from "@/lib/rpc-client";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc } from "@/test/service";

function Harness({ onSaved, onReload }: { onSaved?: () => void; onReload?: () => void }) {
  const { save, conflictDialog } = useSave();
  return (
    <>
      <button
        type="button"
        onClick={() =>
          void save(
            (atVersion) =>
              rpcMutation("customers.upsertCustomer", {
                id: "CUS-1",
                fullName: "Maria Example",
                country: "GRC",
                expectedVersion: atVersion ?? 1,
              }),
            { onSaved, onReload },
          )
        }
      >
        Save
      </button>
      {conflictDialog}
    </>
  );
}

describe("useSave and VersionConflictDialog", () => {
  it("opens on VERSION_CONFLICT and reloads current values", async () => {
    const key = rpcQueryKey("customers.listCustomers");
    queryClient.setQueryData(key, []);
    const onReload = vi.fn();
    serveRpc({
      "customers.upsertCustomer": refusal("VERSION_CONFLICT", "The record changed since it was loaded.", 409, {
        details: { expectedVersion: 1, currentVersion: 2, current: { publicId: "CUS-1", version: 2, deletedAt: null } },
      }),
    });
    renderInApp(<Harness onReload={onReload} />);

    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await screen.findByRole("alertdialog", { name: "Record changed" });
    expect(within(alert).getByText(/Current version/)).toHaveTextContent("2");

    await userEvent.click(within(alert).getByRole("button", { name: /Reload current values/ }));
    await waitFor(() => expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("reapplies through the caller's own save at the current version and fires onSaved", async () => {
    const onSaved = vi.fn();
    let calls = 0;
    const service = serveRpc({
      "customers.upsertCustomer": (args) => {
        calls += 1;
        if (calls === 1) {
          return refusal("VERSION_CONFLICT", "The record changed since it was loaded.", 409, {
            details: { expectedVersion: 1, currentVersion: 4, current: { publicId: "CUS-1", version: 4, deletedAt: null } },
          });
        }
        return { id: "CUS-1", fullName: args.fullName, version: 5 } as never;
      },
    });
    renderInApp(<Harness onSaved={onSaved} />);

    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await screen.findByRole("alertdialog", { name: "Record changed" });
    expect(within(alert).getByText(/Current version/)).toHaveTextContent("4");

    await holdToConfirm(within(alert).getByRole("button", { name: /Hold to reapply changes/ }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(service.sent("customers.upsertCustomer").map((a) => a.expectedVersion)).toEqual([1, 4]);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("omits reapply when the record was deleted elsewhere", async () => {
    serveRpc({
      "customers.upsertCustomer": refusal("VERSION_CONFLICT", "The record was deleted by another change.", 409, {
        details: { expectedVersion: 1, currentVersion: 2, current: { publicId: "CUS-1", version: 2, deletedAt: 1_700_000_000_000 } },
      }),
    });
    renderInApp(<Harness />);

    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await screen.findByRole("alertdialog", { name: "Record changed" });
    expect(within(alert).queryByRole("button", { name: /Hold to reapply changes/ })).not.toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: /Reload current values/ })).toBeInTheDocument();
  });
});
