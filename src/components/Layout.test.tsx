import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Layout from "@/components/Layout";

const PINNED_OPERATIONS_STORAGE_KEY = "korvin_pinned_operations";
const SIDEBAR_COLLAPSED_KEY = "korvin_sidebar_collapsed";

vi.mock("@/components/BrandLogo", () => ({
  default: ({ compact }: { compact?: boolean }) => (
    <div>{compact ? "Brand compact" : "Brand"}</div>
  ),
}));

vi.mock("@/components/CommandPalette", () => ({
  default: () => null,
}));

vi.mock("@/components/SidebarUserPopup", () => ({
  default: () => <div>Sidebar user</div>,
}));

vi.mock("@/context/PageActionsContext", () => ({
  usePageActions: () => null,
}));

describe("Layout sidebar navigation", () => {
  beforeEach(() => {
    window.localStorage.removeItem(PINNED_OPERATIONS_STORAGE_KEY);
    window.localStorage.removeItem(SIDEBAR_COLLAPSED_KEY);
  });

  it("does not keep the Operations landing item active on nested operations pages", () => {
    window.localStorage.setItem(
      PINNED_OPERATIONS_STORAGE_KEY,
      JSON.stringify(["customers"]),
    );

    render(
      <MemoryRouter initialEntries={["/operations/customers/customer/42"]}>
        <Routes>
          <Route
            path="*"
            element={
              <Layout>
                <div>Customers page</div>
              </Layout>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const operationsLink = screen.getByRole("link", { name: /operations/i });
    const customersLink = screen.getByRole("link", { name: /customers/i });

    expect(operationsLink).not.toHaveClass("bg-secondary");
    expect(customersLink).toHaveClass("bg-secondary");
  });

  it("keeps the Operations landing item active on the Operations index page", () => {
    window.localStorage.setItem(
      PINNED_OPERATIONS_STORAGE_KEY,
      JSON.stringify(["customers"]),
    );

    render(
      <MemoryRouter initialEntries={["/operations"]}>
        <Routes>
          <Route
            path="*"
            element={
              <Layout>
                <div>Operations page</div>
              </Layout>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const operationsLink = screen.getByRole("link", { name: /operations/i });
    const customersLink = screen.getByRole("link", { name: /customers/i });

    expect(operationsLink).toHaveClass("bg-secondary");
    expect(customersLink).not.toHaveClass("bg-secondary");
  });

  it("shows an operations pinning prompt when no operation modules are pinned", () => {
    render(
      <MemoryRouter initialEntries={["/operations"]}>
        <Routes>
          <Route
            path="*"
            element={
              <Layout>
                <div>Operations page</div>
              </Layout>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("link", { name: /customers/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Star operations to pin them here."),
    ).toBeInTheDocument();
  });

  it("uses one larger inset for the rail and separates its three main groups", () => {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "1");
    window.localStorage.setItem(
      PINNED_OPERATIONS_STORAGE_KEY,
      JSON.stringify(["crm"]),
    );

    const { container } = render(
      <MemoryRouter initialEntries={["/operations"]}>
        <Routes>
          <Route
            path="*"
            element={
              <Layout>
                <div>Operations page</div>
              </Layout>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const sidebar = container.querySelector("[data-desktop-sidebar]");
    const brandSection = container.querySelector(
      '[data-sidebar-section="brand"]',
    );
    const coreSection = container.querySelector(
      '[data-sidebar-section="core"]',
    );
    const operationsSection = container.querySelector(
      '[data-sidebar-section="operations"]',
    );

    // The collapsed rail insets 12px vertically but only 11px horizontally:
    // w-16 is a BORDER box (it includes the 1px border-r), so a 12px side
    // inset would leave 39px for the 40px icon buttons and the nav would
    // overflow sideways by 1px. 11px keeps the outer width at 64px so the
    // content offset (lg:pl-16) still lines up.
    expect(sidebar).toHaveClass("py-3", "px-[11px]", "gap-3", "w-16");
    expect(brandSection).toHaveClass("gap-3");
    expect(coreSection).toHaveClass("gap-2");
    expect(coreSection).toContainElement(
      screen.getByRole("button", { name: /search/i }),
    );
    expect(coreSection).toContainElement(
      screen.getByRole("link", { name: /dashboard/i }),
    );
    expect(operationsSection).toContainElement(
      screen.getByRole("link", { name: /crm/i }),
    );
  });

  it("names the sidebar search by its visible label, and announces its shortcut as a key shortcut", () => {
    render(
      <MemoryRouter initialEntries={["/operations"]}>
        <Routes>
          <Route
            path="*"
            element={
              <Layout>
                <div>Operations page</div>
              </Layout>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    // Label in name (WCAG 2.5.3): with its label on screen, the button is named by
    // that label alone, not by an aria-label that leaves out the visible "Ctrl+K".
    const search = screen.getByRole("button", { name: "Search" });
    expect(search).toHaveTextContent("Ctrl+K");
    expect(search).not.toHaveAttribute("aria-label");
    expect(search).toHaveAttribute("aria-keyshortcuts", "Control+K Meta+K");
  });
});
