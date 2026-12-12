import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";

import CommandPalette from "@/components/CommandPalette";
import { appWrapper } from "@/test/render";
import { serveRpc } from "@/test/service";

const FOUND = {
  customers: [{ id: "CUS-1", publicId: "CUS-1", fullName: "Anna Konstantinou" }],
  inventoryItems: [],
  suppliers: [],
  catalogItems: [],
  vehicles: [],
};

const palette = (open: boolean) => (
  <MemoryRouter>
    <CommandPalette open={open} onOpenChange={() => {}} anchorRef={{ current: null }} />
  </MemoryRouter>
);

let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  service = serveRpc({ "pageData.searchRecords": FOUND as never });
});

// Record text typed here (a customer's name) must stay out of browser storage,
// which is unencrypted on disk and shared by every business file.
describe("the command palette's recent searches", () => {
  it("are kept for this session only, never in browser storage", async () => {
    const user = userEvent.setup();
    const { rerender } = render(palette(true), { wrapper: appWrapper() });

    await user.type(screen.getByRole("searchbox"), "Anna");
    await waitFor(() => expect(service.sent("pageData.searchRecords")).toContainEqual({ query: "Anna" }));
    await user.keyboard("{Enter}");
    expect(localStorage.length).toBe(0);

    rerender(palette(false));
    rerender(palette(true));
    expect(await screen.findByRole("button", { name: "Anna" })).toBeInTheDocument();
  });

  it("starts with no recent searches", () => {
    render(palette(true), { wrapper: appWrapper() });
    expect(screen.queryByText("Recent Searches")).not.toBeInTheDocument();
  });
});
