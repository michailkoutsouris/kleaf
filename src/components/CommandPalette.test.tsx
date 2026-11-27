import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import CommandPalette from "@/components/CommandPalette";

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: () => ({ data: [{ id: "CUS-1", publicId: "CUS-1", fullName: "Anna Konstantinou" }] }),
}));

const palette = (open: boolean) => (
  <MemoryRouter>
    <CommandPalette open={open} onOpenChange={() => {}} />
  </MemoryRouter>
);

afterEach(() => localStorage.clear());

// Record text typed here (a customer's name) must stay out of browser storage,
// which is unencrypted on disk and shared by every business file.
describe("the command palette's recent searches", () => {
  it("are kept for this session only, never in browser storage", async () => {
    const user = userEvent.setup();
    const { rerender } = render(palette(true));

    await user.type(screen.getByRole("searchbox"), "Anna");
    await user.keyboard("{Enter}");
    expect(localStorage.getItem("commandPaletteRecent")).toBeNull();

    rerender(palette(false));
    rerender(palette(true));
    expect(await screen.findByRole("button", { name: "Anna" })).toBeInTheDocument();
  });

  it("drops the searches an earlier version kept in browser storage", async () => {
    localStorage.setItem("commandPaletteRecent", JSON.stringify(["Anna Konstantinou"]));
    render(palette(true));

    await waitFor(() => expect(localStorage.getItem("commandPaletteRecent")).toBeNull());
    expect(screen.queryByText("Recent Searches")).not.toBeInTheDocument();
  });
});
