import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import CommandPalette from "@/components/CommandPalette";

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: () => ({
    data: {
      customers: [{ id: "CUS-1", publicId: "CUS-1", fullName: "Anna Konstantinou" }],
      inventoryItems: [],
      suppliers: [],
      catalogItems: [],
      vehicles: [],
    },
  }),
}));

const palette = (open: boolean) => (
  <MemoryRouter>
    <CommandPalette open={open} onOpenChange={() => {}} anchorRef={{ current: null }} />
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
    expect(localStorage.length).toBe(0);

    rerender(palette(false));
    rerender(palette(true));
    expect(await screen.findByRole("button", { name: "Anna" })).toBeInTheDocument();
  });

  it("starts with no recent searches", () => {
    render(palette(true));
    expect(screen.queryByText("Recent Searches")).not.toBeInTheDocument();
  });
});
