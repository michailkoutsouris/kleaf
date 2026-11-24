import { act, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Layout from "@/components/Layout";
import { KeyboardMacroProvider } from "@/context/KeyboardMacroContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const PINNED_OPERATIONS_STORAGE_KEY = "korvin_pinned_operations";

vi.mock("@/components/BrandLogo", () => ({ default: () => <div>Brand</div> }));
vi.mock("@/components/CommandPalette", () => ({ default: () => null }));
vi.mock("@/components/SidebarUserPopup", () => ({
  default: () => <div>Sidebar user</div>,
}));
vi.mock("@/context/PageActionsContext", () => ({
  usePageActions: () => null,
}));

const LocationProbe = () => {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
};

const fire = (type: "keydown" | "keyup", init: KeyboardEventInit) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent(type, { bubbles: true, ...init }));
  });

const holdAlt = () => fire("keydown", { key: "Alt", code: "AltLeft", altKey: true });

const renderLayout = (path = "/operations", children?: React.ReactNode) =>
  render(
    <KeyboardMacroProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <Layout>{children ?? <div>Page</div>}</Layout>
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </KeyboardMacroProvider>,
  );

describe("Layout keyboard macro (master modifier)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    // Pin one module so the operations list has a numbered page (1).
    window.localStorage.setItem(
      PINNED_OPERATIONS_STORAGE_KEY,
      JSON.stringify(["customers"]),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reveals the page letters/numbers while the master key is held", () => {
    renderLayout();
    const dashboard = screen.getByRole("link", { name: /dashboard/i });
    expect(within(dashboard).queryByText("D")).toBeNull();

    holdAlt();

    // Dashboard = D, and the pinned Customers module = 1.
    expect(within(dashboard).getByText("D")).toBeInTheDocument();
    const customers = screen.getByRole("link", { name: /customers/i });
    expect(within(customers).getByText("1")).toBeInTheDocument();
  });

  it("jumps to an operations page on master + a number", () => {
    renderLayout("/operations");
    expect(screen.getByTestId("pathname")).toHaveTextContent("/operations");

    fire("keydown", { key: "1", code: "Digit1", altKey: true });

    expect(screen.getByTestId("pathname")).toHaveTextContent(
      "/operations/customers",
    );
  });

  it("opens the Dashboard on master + D", () => {
    renderLayout("/operations");
    fire("keydown", { key: "d", code: "KeyD", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");
  });

  it("has no assistant: no sidebar entry, and master + B opens nothing", () => {
    renderLayout("/operations");
    holdAlt();
    expect(screen.queryByRole("link", { name: /agent|B\.R\.O/i })).toBeNull();
    expect(screen.queryByText("B")).toBeNull();

    fire("keydown", { key: "b", code: "KeyB", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/operations");
  });

  it("ignores mapped keys without the master modifier", () => {
    renderLayout("/operations");
    fire("keydown", { key: "1", code: "Digit1" });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/operations");
  });

  it("toggles to the previous page on a quick master + Backspace tap", () => {
    renderLayout("/operations");
    fire("keydown", { key: "d", code: "KeyD", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");

    // Tap (keydown + immediate keyup): stays on the previous page.
    fire("keydown", { key: "Backspace", code: "Backspace", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/operations");
    fire("keyup", { key: "Backspace", code: "Backspace", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/operations");
  });

  it("peeks the previous page on a held master + Backspace and snaps back", () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    renderLayout("/operations");
    fire("keydown", { key: "d", code: "KeyD", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");

    fire("keydown", { key: "Backspace", code: "Backspace", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/operations");

    // Held past the peek threshold → release snaps back to the origin page.
    vi.setSystemTime(600);
    fire("keyup", { key: "Backspace", code: "Backspace", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");
  });

  it("switches the current page's tab on master + a letter", () => {
    renderLayout(
      "/operations/inventory",
      <Tabs defaultValue="items">
        <TabsList macroKeys>
          <TabsTrigger value="items">Items</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
        </TabsList>
        <TabsContent value="items">Items panel</TabsContent>
        <TabsContent value="categories">Categories panel</TabsContent>
      </Tabs>,
    );

    const [itemsTab, categoriesTab] = screen.getAllByRole("tab");
    expect(itemsTab).toHaveAttribute("data-state", "active");

    // W is the 2nd letter for the Alt master → the 2nd tab.
    fire("keydown", { key: "w", code: "KeyW", altKey: true });

    expect(categoriesTab).toHaveAttribute("data-state", "active");
    expect(itemsTab).toHaveAttribute("data-state", "inactive");
  });

  it("uses the shifted letters for a Cmd master (E = first tab, W inert)", () => {
    window.localStorage.setItem("korvin_master_key", "meta");
    renderLayout(
      "/operations/inventory",
      <Tabs defaultValue="items">
        <TabsList macroKeys>
          <TabsTrigger value="items">Items</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
        </TabsList>
        <TabsContent value="items">Items panel</TabsContent>
        <TabsContent value="categories">Categories panel</TabsContent>
      </Tabs>,
    );

    const [itemsTab, categoriesTab] = screen.getAllByRole("tab");

    // W must NOT be mapped for meta (Cmd+W closes the tab in a real browser).
    fire("keydown", { key: "w", code: "KeyW", metaKey: true });
    expect(itemsTab).toHaveAttribute("data-state", "active");

    // R is the 2nd letter for meta (E,R,T,…) → the 2nd tab.
    fire("keydown", { key: "r", code: "KeyR", metaKey: true });
    expect(categoriesTab).toHaveAttribute("data-state", "active");
  });
});
