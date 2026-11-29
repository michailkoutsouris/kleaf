import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Layout from "@/components/Layout";
import { PageHeader } from "@/components/ui/page-header";
import { PageActionsProvider } from "@/context/PageActionsContext";
import { NAV_MODULES, pageImageSlug } from "@/lib/navigation";

const SIDEBAR_COLLAPSED_KEY = "korvin_sidebar_collapsed";
const CLOSED_GROUPS_KEY = "korvin_nav_closed_groups";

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

const renderShell = (path: string, page: React.ReactNode = <div>Page</div>) =>
  render(
    <PageActionsProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="*" element={<Layout>{page}</Layout>} />
        </Routes>
      </MemoryRouter>
    </PageActionsProvider>,
  );

describe("the shell's sidebar", () => {
  beforeEach(() => {
    window.localStorage.removeItem(SIDEBAR_COLLAPSED_KEY);
    window.localStorage.removeItem(CLOSED_GROUPS_KEY);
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

  it("marks Suppliers & Orders on the page's older addresses", () => {
    renderShell("/operations/purchase-orders");
    expect(screen.getByRole("link", { name: "Suppliers & Orders" })).toHaveAttribute("aria-current", "page");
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

  it("folds to an icon rail whose links keep their names", () => {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "1");
    const { container } = renderShell("/operations/crm");

    expect(container.querySelector("[data-desktop-sidebar]")).toHaveAttribute("data-state", "rail");
    expect(screen.getByRole("link", { name: "CRM" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "CRM" })).toHaveAttribute("data-tip", "CRM");
    // No group headings in the rail, so nothing is folded away there.
    expect(screen.queryByRole("button", { name: "Sales" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(container.querySelector("[data-desktop-sidebar]")).toHaveAttribute("data-state", "open");
    expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe("0");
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

  it("names the sidebar search by its visible label, and announces its shortcut as a key shortcut", () => {
    renderShell("/dashboard");

    // Label in name (WCAG 2.5.3): with its label on screen, the button is named by
    // that label alone, not by an aria-label that leaves out the visible "Ctrl+K".
    const search = screen.getByRole("button", { name: "Search" });
    expect(search).toHaveTextContent("Ctrl+K");
    expect(search).not.toHaveAttribute("aria-label");
    expect(search).toHaveAttribute("aria-keyshortcuts", "Control+K Meta+K");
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

describe("the page's landscape", () => {
  it("has one picture per module, a record's page using its module's", () => {
    const slugs = [
      ["/dashboard", "dashboard"],
      ["/operations/sales", "sales"],
      ["/operations/invoicing", "invoicing"],
      ["/operations/quotes", "quotes"],
      ["/operations/customers", "customers"],
      ["/operations/crm", "crm"],
      ["/operations/register-closure", "register-closure"],
      ["/operations/products-services", "products-services"],
      ["/operations/inventory", "inventory"],
      ["/operations/suppliers-orders", "suppliers-orders"],
      ["/operations/calendar", "calendar"],
      ["/operations/appointments", "appointments"],
      ["/operations/vehicles", "vehicles"],
      ["/operations/accommodation", "accommodation"],
      ["/operations/reports", "reports"],
      ["/operations/history", "history"],
      ["/operations/personnel", "personnel"],
      ["/operations/locations", "locations"],
      ["/settings/organization", "settings"],
      ["/operations/customers/customer/42", "customers"],
      ["/operations/suppliers-orders/supplier/SUP-1", "suppliers-orders"],
      ["/operations/vehicles/vehicle/VEH-1", "vehicles"],
      ["/operations/purchase-orders", "suppliers-orders"],
      ["/nowhere", null],
    ] as const;
    for (const [path, slug] of slugs) expect(pageImageSlug(path)).toBe(slug);
  });

  it("stays invisible until its picture has loaded, so a missing one shows nothing", () => {
    const { container } = renderShell("/operations/sales");
    const image = container.querySelector<HTMLImageElement>("img[data-page-image]")!;

    expect(image).toHaveAttribute("src", "/page-images/sales.jpg");
    expect(image).toHaveAttribute("alt", "");
    expect(image).not.toHaveAttribute("data-shown");
    fireEvent.error(image);
    expect(image).not.toHaveAttribute("data-shown");
    fireEvent.load(image);
    expect(image).toHaveAttribute("data-shown");
  });
});
