import type { ReactNode } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { OPERATION_PAGE_ACCENTS } from "@/components/services/ServicePageShell";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import Operations from "@/pages/Operations";

const PINNED_OPERATIONS_STORAGE_KEY = "korvin_pinned_operations";

vi.mock("@/components/Layout", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/PageTransition", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

// An old plan that included nothing: Operations must not ask for it or show it.
const useRpcQueryMock = vi.fn((..._args: unknown[]) => ({
  data: { plan: "free", features: {} },
  isPending: false,
  isError: false,
}));
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

const renderOperations = () =>
  render(
    <TooltipProvider delayDuration={0}>
      <MemoryRouter initialEntries={["/operations"]}>
        <Routes>
          <Route path="/operations" element={<Operations />} />
          <Route
            path="/operations/accommodation"
            element={<div>Accommodation page</div>}
          />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  );

describe("Operations page pins", () => {
  beforeEach(() => {
    window.localStorage.removeItem(PINNED_OPERATIONS_STORAGE_KEY);
  });

  it("pins an operation from the star button without opening the module", () => {
    renderOperations();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Pin operation to sidebar: Accommodation",
      }),
    );

    expect(screen.queryByText("Accommodation page")).not.toBeInTheDocument();
    expect(
      JSON.parse(
        window.localStorage.getItem(PINNED_OPERATIONS_STORAGE_KEY) ?? "[]",
      ),
    ).toEqual(["accommodation"]);
    expect(
      screen.getByRole("button", {
        name: "Unpin operation from sidebar: Accommodation",
      }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("offers every module with no plan badge or lock", () => {
    renderOperations();

    // The three modules that used to carry a plan badge.
    for (const title of ["Accommodation", "Invoicing", "Reports"]) {
      const card = screen.getByText(title).closest<HTMLElement>("[data-icon-target]");
      expect(card, title).not.toBeNull();
      expect(
        within(card as HTMLElement).queryByText(/^(Free|Starter|Growth|Business|Enterprise)$/),
        title,
      ).toBeNull();
    }
    expect(useRpcQueryMock).not.toHaveBeenCalled();
  });

  it("keeps card navigation working outside the star button", () => {
    renderOperations();

    fireEvent.click(screen.getByText("Accommodation"));

    expect(screen.getByText("Accommodation page")).toBeInTheDocument();
  });

  it("gives CRM its own page and Operations-card accent", () => {
    renderOperations();

    expect(OPERATION_PAGE_ACCENTS.crm).toBe(
      "korvin-page-accent korvin-page-accent-crm",
    );
    expect(OPERATION_PAGE_ACCENTS.crm).not.toBe(
      OPERATION_PAGE_ACCENTS.customers,
    );

    const crmCard = screen.getByText("CRM").closest("[data-icon-target]");
    expect(crmCard).not.toBeNull();
    expect(crmCard?.querySelector(".text-fuchsia-700")).not.toBeNull();
    expect(crmCard?.innerHTML).toContain("rgba(217,70,239");
  });

  it("shows each module's Phosphor icon, animated on card hover", () => {
    renderOperations();
    const CrmIcon = OPERATION_MODULE_ICONS.crm;
    const { container: reference } = render(<CrmIcon />);

    const crmCard = screen.getByText("CRM").closest("[data-icon-target]");
    const glyph = crmCard?.querySelector("svg.korvin-animated-icon");

    expect(glyph?.innerHTML).toBe(reference.querySelector("svg")?.innerHTML);
  });

  it("uses distinct icons for Appointments and Calendar", () => {
    renderOperations();
    const glyphOf = (title: string) =>
      screen
        .getByText(title)
        .closest("[data-icon-target]")
        ?.querySelector("svg.korvin-animated-icon")?.innerHTML;

    expect(glyphOf("Appointments")).toBeTruthy();
    expect(glyphOf("Appointments")).not.toBe(glyphOf("Calendar"));
  });
});
