import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NeedsAttentionCard } from "@/components/dashboard/NeedsAttentionCard";
import { setFormatOverride } from "@/lib/formats";
import { LANGUAGES, setLanguage, t, type Language } from "@/lib/i18n";

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

const reminders = [
  {
    id: "expiring_lot:LTN-SOON0001",
    category: "expiring_lot",
    severity: "info",
    title: "Oil 5W30",
    detail: "Lot L-SOON (4) expires on 2026-12-10",
    entityId: "ITM-OIL00001",
    date: "2026-12-10",
    meta: { lotNumber: "L-SOON", quantity: 4, expired: false },
    action: { label: "Open lots", to: "/operations/inventory?lots=ITM-OIL00001" },
  },
  {
    id: "follow_up:LED-FLEET001",
    category: "follow_up",
    severity: "info",
    title: "Fleet contract",
    detail: "Follow up on 2026-12-01",
    entityId: "LED-FLEET001",
    date: "2026-12-01",
    action: { label: "Open lead", to: "/operations/crm?lead=LED-FLEET001" },
  },
  {
    id: "receivable:SAL-ATTN0001",
    category: "receivable",
    severity: "warning",
    title: "Jane",
    detail: "Owes 100.00 since 2026-10-17",
    entityId: "SAL-ATTN0001",
    amount: 100,
    date: "2026-10-17",
    meta: { customerId: "CUS-JANE0001" },
    action: { label: "Open customer", to: "/operations/customers/customer/CUS-JANE0001" },
  },
];

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: () => ({ data: { reminders, counts: { total: reminders.length, warning: 1 } }, isPending: false }),
}));

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

const renderCard = () =>
  render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <Routes>
        <Route path="/dashboard" element={<NeedsAttentionCard />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

afterEach(() => {
  setLanguage("en");
  setFormatOverride(null);
});

describe("the Needs attention card", () => {
  it("names an expiring lot and a due follow-up by their own category", () => {
    setFormatOverride("en-GB");
    renderCard();
    expect(screen.getByRole("button", { name: /Oil 5W30/ })).toHaveTextContent("Expiring lot · L-SOON (4) · 10/12/2026");
    expect(screen.getByRole("button", { name: /Fleet contract/ })).toHaveTextContent("Follow-up due · 01/12/2026");
  });

  it.each(Object.keys(LANGUAGES) as Language[])("labels both new categories in %s", (language) => {
    setLanguage(language);
    renderCard();
    for (const label of ["Expiring lot", "Follow-up due"]) {
      if (language !== "en") expect(t(label)).not.toBe(label);
      expect(screen.getByText(new RegExp(`^${t(label)} ·`))).toBeInTheDocument();
    }
  });

  it.each([
    ["Oil 5W30", "/operations/inventory?lots=ITM-OIL00001"],
    ["Fleet contract", "/operations/crm?lead=LED-FLEET001"],
    ["Jane", "/operations/customers/customer/CUS-JANE0001"],
  ])("opens %s's record", (title, path) => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(title) }));
    expect(screen.getByTestId("where")).toHaveTextContent(path);
  });
});
