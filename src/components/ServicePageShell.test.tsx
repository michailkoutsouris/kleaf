import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ServicePageShell } from "./ServicePageShell";
import { renderInApp } from "@/test/render";

const read = (state: { data?: unknown; isPending?: boolean; isError?: boolean }) => ({
  data: state.data,
  isPending: state.isPending ?? false,
  isError: state.isError ?? false,
  refetch: vi.fn(),
});

describe("the page shell's reads", () => {
  it("shows the page's shape while a read first loads", () => {
    renderInApp(<ServicePageShell title="Page" reads={[read({ data: [] }), read({ isPending: true })]}>content</ServicePageShell>);
    expect(screen.queryByText("content")).not.toBeInTheDocument();
  });

  it("shows one failure when a read failed with nothing loaded, and Try again refetches the failed reads", () => {
    const failed = read({ isError: true });
    const loaded = read({ data: [] });
    renderInApp(<ServicePageShell title="Page" reads={[loaded, failed]}>content</ServicePageShell>);
    expect(screen.queryByText("content")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(failed.refetch).toHaveBeenCalledTimes(1);
    expect(loaded.refetch).not.toHaveBeenCalled();
  });

  it("keeps showing the last loaded content under the stale notice when a refresh failed", () => {
    renderInApp(<ServicePageShell title="Page" reads={[read({ data: [], isError: true })]}>content</ServicePageShell>);
    expect(screen.getByText("content")).toBeInTheDocument();
    expect(screen.getByText("This list couldn't be refreshed. It shows what was loaded last.")).toBeInTheDocument();
  });
});
