import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { getPreference } from "@/lib/preferences";
import { preferenceKey } from "@/shared/preferences";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Layout from "@/components/Layout";
import { PageHeader } from "@/components/ui/page-header";
import { PageActionsProvider } from "@/context/PageActionsContext";
import { NAV_MODULES } from "@/lib/modules";
import { queryClient } from "@/lib/query-client";

/** The local service: the unread count is `unread`, every other read is empty. */
let unread = 0;
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(url.endsWith("/notifications.unreadCount") ? { count: unread } : url.endsWith("/notifications.list") ? [] : {}),
    ),
  );
});
afterEach(() => queryClient.clear());

const renderShell = (path: string, page: React.ReactNode = <div>Page</div>) =>
  render(
    <QueryClientProvider client={queryClient}>
      <PageActionsProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="*" element={page} />
            </Route>
          </Routes>
        </MemoryRouter>
      </PageActionsProvider>
    </QueryClientProvider>,
  );

describe("the shell's sidebar", () => {
  beforeEach(() => {
    window.localStorage.removeItem(preferenceKey("sidebarCollapsed"));
    window.localStorage.removeItem(preferenceKey("navClosedGroups"));
  });

  it("lists every module, grouped, one click away", () => {
    renderShell("/dashboard");
    const nav = screen.getByRole("navigation", { name: "Main navigation" });

    expect(within(nav).getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/dashboard");
    for (const item of NAV_MODULES) {
      expect(within(nav).getByRole("link", { name: item.label })).toHaveAttribute("href", item.path);
    }
    for (const group of ["Sales", "Stock", "Purchasing", "Schedule", "Workshop", "Stays", "Business"]) {
      expect(within(nav).getByRole("button", { name: group })).toHaveAttribute("aria-expanded", "true");
    }
  });

  it("marks the module of the page you are on, on pages under it too", () => {
    renderShell("/operations/customers/customer/42");

    expect(screen.getByRole("link", { name: "Customers" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Sales" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
  });

  it("folds a group to its heading, keeps the current page in view and remembers the choice", () => {
    const { unmount } = renderShell("/operations/customers");

    fireEvent.click(screen.getByRole("button", { name: "Sales" }));

    expect(screen.getByRole("button", { name: "Sales" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Quotes" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Customers" })).toBeInTheDocument();

    unmount();
    renderShell("/dashboard");
    expect(screen.getByRole("button", { name: "Sales" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Customers" })).not.toBeInTheDocument();
  });

  it("hides altogether by the top bar's toggle, which stays, keeps focus and says what it does, and remembers the choice", () => {
    const { container, unmount } = renderShell("/operations/crm", <PageHeader title="CRM" />);
    const sidebar = container.querySelector("[data-desktop-sidebar]");
    const topBar = container.querySelector<HTMLElement>("[data-topbar]")!;
    // The page head carries no toggle of its own.
    expect(within(screen.getByRole("banner")).queryByRole("button", { name: "Collapse sidebar" })).not.toBeInTheDocument();

    const toggle = within(topBar).getByRole("button", { name: "Collapse sidebar" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAttribute("aria-controls", sidebar!.id);
    toggle.focus();
    fireEvent.click(toggle);

    expect(sidebar).toHaveAttribute("data-state", "closed");
    expect(sidebar).toHaveClass("invisible");
    expect(toggle).toHaveAccessibleName("Expand sidebar");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveFocus();
    expect(getPreference("sidebarCollapsed")).toBe(true);

    unmount();
    const again = renderShell("/operations/crm", <PageHeader title="CRM" />);
    expect(again.container.querySelector("[data-desktop-sidebar]")).toHaveAttribute("data-state", "closed");
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(again.container.querySelector("[data-desktop-sidebar]")).toHaveAttribute("data-state", "open");
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toHaveAttribute("aria-expanded", "true");
    expect(getPreference("sidebarCollapsed")).toBe(false);
  });

  it("moves between links with the arrow keys", () => {
    renderShell("/dashboard");
    const dashboard = screen.getByRole("link", { name: "Dashboard" });
    dashboard.focus();

    fireEvent.keyDown(dashboard, { key: "ArrowDown" });
    expect(screen.getByRole("button", { name: "Sales" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(screen.getByRole("link", { name: "Sales" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(screen.getByRole("link", { name: "Locations" })).toHaveFocus();
  });

  it("names the top bar search by its label and exposes the shortcut to assistive technology", () => {
    const { container } = renderShell("/dashboard");

    const search = screen.getByRole("button", { name: "Search" });
    expect(container.querySelector("[data-topbar]")).toContainElement(search);
    expect(container.querySelector("[data-desktop-sidebar]")).not.toContainElement(search);
    // The "/" that opens it is always shown, as a hint outside the button's name.
    expect(within(search).getByText("/")).toHaveAttribute("aria-hidden", "true");
    expect(search).not.toHaveAttribute("aria-label");
    expect(search).toHaveAttribute("aria-keyshortcuts", "/ Control+K Meta+K");
  });
});

describe("the top bar's notification bell", () => {
  it("names the unread count, shows it as a badge, and reports whether its panel is open", async () => {
    unread = 0;
    const { unmount } = renderShell("/dashboard");
    const quiet = screen.getByRole("button", { name: "Notifications" });
    expect(quiet).toHaveAttribute("aria-expanded", "false");
    expect(quiet).toHaveTextContent("");
    unmount();
    queryClient.clear();

    unread = 3;
    renderShell("/dashboard");
    const bell = await screen.findByRole("button", { name: "Notifications, 3 unread" });
    expect(bell).toHaveTextContent("3");
    fireEvent.click(bell);
    expect(bell).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(bell);
    expect(bell).toHaveAttribute("aria-expanded", "false");
    unread = 0;
  });

  it("opens the notification center beside the page: focus goes in, Escape closes it and gives focus back", async () => {
    renderShell("/dashboard");
    const bell = screen.getByRole("button", { name: "Notifications" });
    expect(bell).toHaveAttribute("aria-controls", "kleaf-notifications");
    const center = document.getElementById("kleaf-notifications")!;
    expect(center).toHaveAttribute("data-state", "closed");

    fireEvent.click(bell);
    expect(center).toHaveAttribute("data-state", "open");
    expect(center).toHaveFocus();
    expect(document.documentElement).toHaveAttribute("data-notifications-open");

    fireEvent.keyDown(center, { key: "Escape" });
    expect(center).toHaveAttribute("data-state", "closed");
    expect(bell).toHaveFocus();
    expect(document.documentElement).not.toHaveAttribute("data-notifications-open");
  });
});

describe("the page panel's head", () => {
  it("shows a list page's title as the page's one h1", () => {
    renderShell("/operations/customers", <PageHeader title="Customers" />);

    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent("Customers");
    expect(screen.getByRole("banner")).toContainElement(headings[0]);
  });

  it("shows a detail page's breadcrumbs and leaves the record's heading in the page", () => {
    renderShell(
      "/operations/customers/customer/42",
      <PageHeader title="Maria Example" breadcrumbs={<nav aria-label="Breadcrumb">Customers / Maria Example</nav>} />,
    );

    expect(screen.getByRole("banner")).toContainElement(screen.getByRole("navigation", { name: "Breadcrumb" }));
    const heading = screen.getByRole("heading", { level: 1, name: "Maria Example" });
    expect(screen.getByRole("main")).toContainElement(heading);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // The record is no page of the sidebar's own: Customers stands for it.
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(within(nav).queryByText(/· 42/)).not.toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: /Customers/ })).toHaveAttribute("aria-current", "page");
  });

  it("names the record in the window title on a record's page, and the module on a list page", () => {
    const { unmount } = renderShell(
      "/operations/customers/customer/42",
      <PageHeader title="Maria Example" breadcrumbs={<nav aria-label="Breadcrumb">Customers / Maria Example</nav>} />,
    );
    expect(document.title).toBe("kleaf - Maria Example");
    unmount();

    renderShell("/operations/customers", <PageHeader title="Customers" />);
    expect(document.title).toBe("kleaf - Customers");
  });

  it("pins as a slim strip once the page is scrolled, and lets go back at the top", () => {
    const { container } = renderShell("/operations/customers", <PageHeader title="Customers" />);
    const panel = container.querySelector<HTMLElement>("[data-shell-scroll]")!;
    const head = screen.getByRole("banner");

    expect(head).not.toHaveAttribute("data-stuck");
    panel.scrollTop = 120;
    fireEvent.scroll(panel);
    expect(head).toHaveAttribute("data-stuck");
    panel.scrollTop = 0;
    fireEvent.scroll(panel);
    expect(head).not.toHaveAttribute("data-stuck");
  });

  it("has no window buttons of its own outside the desktop shell", () => {
    renderShell("/dashboard");
    expect(screen.queryByRole("button", { name: "Close window" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Lock" })).not.toBeInTheDocument();
  });
});
