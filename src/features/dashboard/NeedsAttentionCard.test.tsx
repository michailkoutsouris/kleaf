import { fireEvent, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { NeedsAttentionCard } from "./NeedsAttentionCard";
import { setFormatOverride } from "@/lib/formats";
import { LANGUAGES, setLanguage, t, type Language } from "@/lib/i18n";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";

const reminders: RpcFixture<"reminders.listReminders">["reminders"] = [
  {
    id: "expiring_lot:LTN-SOON0001",
    category: "expiring_lot",
    severity: "info",
    name: "Oil 5W30",
    entityId: "ITM-OIL00001",
    date: "2026-12-10",
    meta: { lotNumber: "L-SOON", quantity: 4, expired: false },
    link: { to: "lots", id: "ITM-OIL00001" },
  },
  {
    id: "follow_up:LED-FLEET001",
    category: "follow_up",
    severity: "info",
    name: "Fleet contract",
    entityId: "LED-FLEET001",
    date: "2026-12-01",
    link: { to: "lead", id: "LED-FLEET001" },
  },
  {
    id: "receivable:SAL-ATTN0001",
    category: "receivable",
    severity: "warning",
    name: "Jane",
    entityId: "SAL-ATTN0001",
    amount: 100,
    date: "2026-10-17",
    meta: { customerId: "CUS-JANE0001" },
    link: { to: "customer", id: "CUS-JANE0001" },
  },
  {
    id: "receivable:SAL-WALK0001",
    category: "receivable",
    severity: "warning",
    entityId: "SAL-WALK0001",
    amount: 20,
    date: "2026-10-17",
    meta: { customerId: "" },
    link: { to: "sales" },
  },
  {
    id: "appointment:APT-NONAME01",
    category: "appointment",
    severity: "info",
    entityId: "APT-NONAME01",
    date: "2026-12-02",
    meta: { appointmentType: "tire_swap" },
    link: { to: "appointments" },
  },
];

// The local service: the reminders above.
beforeEach(() => {
  serveRpc({ "reminders.listReminders": { reminders, counts: { total: reminders.length, warning: 1 } } });
});

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

/** The card, once its reminders have loaded. */
async function renderCard() {
  renderInApp(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <Routes>
        <Route path="/dashboard" element={<NeedsAttentionCard />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
    { business: { currency: "GBP" } },
  );
  await screen.findByRole("button", { name: /Oil 5W30/ });
}

afterEach(() => {
  setFormatOverride(null);
});

describe("the Needs attention card", () => {
  it("names an expiring lot and a due follow-up by their own category", async () => {
    setFormatOverride("en-GB");
    await renderCard();
    expect(screen.getByRole("button", { name: /Oil 5W30/ })).toHaveTextContent("Expiring lot · L-SOON (4) · 10/12/2026");
    expect(screen.getByRole("button", { name: /Fleet contract/ })).toHaveTextContent("Follow-up due · 01/12/2026");
  });

  it("words a record without a name of its own as lists do: a walk-in customer, the appointment's type", async () => {
    await renderCard();
    expect(screen.getByRole("button", { name: /Walk-in customer/ })).toHaveTextContent("Overdue");
    expect(screen.getByRole("button", { name: /Tire swap/ })).toHaveTextContent("Upcoming appointment");
  });

  it.each(Object.keys(LANGUAGES) as Language[])("labels both new categories in %s", async (language) => {
    setLanguage(language);
    await renderCard();
    for (const label of ["Expiring lot", "Follow-up due"]) {
      if (language !== "en") expect(t(label)).not.toBe(label);
      expect(screen.getByText(new RegExp(`^${t(label)} ·`))).toBeInTheDocument();
    }
  });

  it.each([
    ["Oil 5W30", "/operations/inventory?lots=ITM-OIL00001"],
    ["Fleet contract", "/operations/crm?lead=LED-FLEET001"],
    ["Jane", "/operations/customers/customer/CUS-JANE0001"],
  ])("opens %s's record", async (title, path) => {
    await renderCard();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(title) }));
    expect(screen.getByTestId("where")).toHaveTextContent(path);
  });
});
