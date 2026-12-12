import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { setPreference } from "@/lib/preferences";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Layout from "@/components/Layout";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { queryClient } from "@/lib/query-client";

// The local service, with nothing in it.
beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => Response.json({}))));
afterEach(() => queryClient.clear());

const LocationProbe = () => {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
};

const fire = (type: "keydown" | "keyup", init: KeyboardEventInit) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent(type, { bubbles: true, ...init }));
  });

const holdAlt = () => fire("keydown", { key: "Alt", code: "AltLeft", altKey: true });

const renderLayout = (path = "/operations/history", children?: React.ReactNode) =>
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<Layout />}>
            <Route
              path="*"
              element={
                <>
                  {children ?? <div>Page</div>}
                  <LocationProbe />
                </>
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("Layout keyboard macro (master modifier)", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows each sidebar page's shortcut, master key included, at the end of its row while the master key is held", () => {
    const chips = [["Dashboard", /^(⌥|Alt\+)D$/], ["Sales", /^(⌥|Alt\+)1$/], ["Customers", /^(⌥|Alt\+)4$/]] as const;
    renderLayout();
    for (const [, chip] of chips) expect(screen.queryByText(chip)).toBeNull();
    holdAlt();

    // Outside the link, so the page's name stays its name; hidden from assistive tech.
    for (const [label, chip] of chips) {
      const link = screen.getByRole("link", { name: label });
      expect(link).toHaveTextContent(new RegExp(`^${label}$`));
      const indicator = screen.getByText(chip);
      expect(link.parentElement).toContainElement(indicator);
      expect(indicator).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("jumps to an operations page on master + a number", () => {
    renderLayout();
    expect(screen.getByTestId("pathname")).toHaveTextContent("/operations/history");

    fire("keydown", { key: "4", code: "Digit4", altKey: true });

    expect(screen.getByTestId("pathname")).toHaveTextContent(
      "/operations/customers",
    );
  });

  it("opens the Dashboard on master + D", () => {
    renderLayout();
    fire("keydown", { key: "d", code: "KeyD", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");
  });

  it("ignores mapped keys without the master modifier", () => {
    renderLayout();
    fire("keydown", { key: "1", code: "Digit1" });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/operations/history");
  });

  it("toggles to the previous page on a quick master + Backspace tap", () => {
    renderLayout();
    fire("keydown", { key: "d", code: "KeyD", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");

    // Tap (keydown + immediate keyup): stays on the previous page.
    fire("keydown", { key: "Backspace", code: "Backspace", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/operations/history");
    fire("keyup", { key: "Backspace", code: "Backspace", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/operations/history");
  });

  it("peeks the previous page on a held master + Backspace and snaps back", () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    renderLayout();
    fire("keydown", { key: "d", code: "KeyD", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");

    fire("keydown", { key: "Backspace", code: "Backspace", altKey: true });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/operations/history");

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
    setPreference("masterKey", "meta");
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
