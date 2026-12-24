import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RegisterClosureDialog, {
  type RegisterClosureReconciliationData,
  type RegisterClosureRecord,
} from "./RegisterClosureDialog";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";

const toastSpy = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastSpy(...args) }));

/** The local service: `locations` to pick from. */
let locations: RpcFixture<"locations.listLocations"> = [];
let service: ReturnType<typeof serveRpc>;
/** Every closure save sent. */
const saves = () => service.sent("registerClosures.upsertRegisterClosure");
beforeEach(() => {
  locations = [{ publicId: "LOC-1", name: "Main store", code: null, isDefault: false }];
  service = serveRpc({ "locations.listLocations": () => locations });
  // 23:30 on 30 November in the business's Los Angeles is already 1 December on a UTC computer.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T07:30:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

/** Today in the business time zone. */
const today = "2026-11-30";

const reconciliationFixture: RegisterClosureReconciliationData = {
  expectedByDate: {
    [today]: { totalSales: 100, cashSales: 60, cardSales: 40 },
    "2026-03-03": { totalSales: 200, cashSales: 150, cardSales: 50 },
  },
  closuresByDate: {
    "2026-03-03": [{ id: "RCL-EXISTING", totalSales: 220, cardSales: 70 }],
  },
};

const closureFixture: RegisterClosureRecord = {
  currency: null,
  notes: undefined,
  version: 1,
  deletedAt: null,
  updatedAt: 0,
  id: "RCL-EXISTING",
  date: "2026-03-03",
  openingCash: 0,
  cashSales: 150,
  cardSales: 70,
  totalSales: 220,
  closingCash: 150,
  locationId: "LOC-1",
  expectedTotalSales: 200,
  expectedCashSales: 150,
  expectedCardSales: 50,
  warnings: [],
  createdAt: 1,
};

const FIELDS = {
  "cash-sales": /^Cash takings/,
  "card-sales": /^Card takings/,
  "total-sales": /^Total takings/,
  "opening-cash": /^Opening cash/,
  "measured-income": /^Measured daily income/,
  "closing-cash": /^Closing cash/,
};
const moneyInput = (field: keyof typeof FIELDS) => screen.getByLabelText<HTMLInputElement>(FIELDS[field]);

const pickLocation = async () => {
  fireEvent.click(screen.getByRole("combobox", { name: /^Location/ }));
  fireEvent.click(await screen.findByRole("option", { name: /Main store/ }));
};

const fillMoney = (field: keyof typeof FIELDS, value: string) => {
  fireEvent.change(moneyInput(field), { target: { value } });
};

const renderDialog = (
  props: Partial<ComponentProps<typeof RegisterClosureDialog>> = {},
) =>
  renderInApp(<RegisterClosureDialog open onClose={vi.fn()} baseRegisterAmount={50} reconciliation={reconciliationFixture} {...props} />, {
    business: { timeZone: "America/Los_Angeles", currency: "EUR" },
  });

describe("RegisterClosureDialog", () => {
  it("shows today's expected values and defaults the opening float on create", async () => {
    renderDialog();

    expect(moneyInput("opening-cash").value).toBe("50");
    expect((await screen.findAllByText("€100.00")).length).toBeGreaterThan(0);
    // Expected column, keyed by today's date: total / cash / card.
    expect(screen.getAllByText("€100.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€60.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€40.00").length).toBeGreaterThan(0);
  });

  it("shows the closure date's expected values on edit and hydrates a zero opening float", async () => {
    renderDialog({ closure: closureFixture });

    // A stored opening float of 0 is a value, not an empty field.
    expect(moneyInput("opening-cash").value).toBe("0");
    // Expected totals come from the edited closure's date, not today.
    expect((await screen.findAllByText("€200.00")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("€150.00").length).toBeGreaterThan(0);
  });

  it("shows a live drawer variance with the Over/Short/Balanced badge and To bank", async () => {
    renderDialog();
    await screen.findAllByText("€100.00");

    fillMoney("cash-sales", "60");
    fillMoney("card-sales", "40");
    fillMoney("closing-cash", "100");

    // Expected drawer = 50 opening + 60 declared cash = 110; counted 100.
    expect(screen.getByText("Short")).toBeInTheDocument();
    expect(screen.getByText("-€10.00")).toBeInTheDocument();
    expect(screen.getByText("To bank:", { exact: false })).toBeInTheDocument();

    fillMoney("closing-cash", "110");
    expect(screen.getByText("Balanced")).toBeInTheDocument();
    expect(screen.queryByText("Short")).not.toBeInTheDocument();
  });

  it("predicts the reconciliation warnings the save will record", () => {
    renderDialog();

    // Declared 120 total vs expected 100 → sales + card mismatches; drawer
    // balanced (50 + 60 = 110... closing 110 vs opening + expected cash 110).
    fillMoney("cash-sales", "60");
    fillMoney("card-sales", "60");
    fillMoney("closing-cash", "110");

    expect(
      screen.getByText("Saving will record 2 reconciliation warnings"),
    ).toBeInTheDocument();
  });

  it("blocks submit without a location", async () => {
    renderDialog();

    fillMoney("cash-sales", "60");
    fillMoney("card-sales", "40");
    fillMoney("closing-cash", "110");

    fireEvent.click(
      screen.getByRole("button", { name: /Close the register/ }),
    );

    // The reason sits where the location is picked, not in a toast.
    expect(await screen.findByText("Location is required")).toBeInTheDocument();
    expect(toastSpy).not.toHaveBeenCalled();
    expect(saves()).toEqual([]);
  });

  it("requires a note when the drawer variance is €1 or more", async () => {
    renderDialog();

    await pickLocation();
    fillMoney("cash-sales", "60");
    fillMoney("card-sales", "40");
    // Variance −10 vs opening + declared cash → note required.
    fillMoney("closing-cash", "100");

    fireEvent.click(
      screen.getByRole("button", { name: /Close the register/ }),
    );

    await waitFor(() => {
      expect(
        screen.getByText("Add a note explaining the cash drawer difference"),
      ).toBeInTheDocument();
    });
    expect(saves()).toEqual([]);

    fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), {
      target: { value: "Cash drop to the safe at noon" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Close the register/ }),
    );

    await waitFor(() => expect(saves()).toHaveLength(1));
  });

  it("back-derives the missing tender from a typed total, keeping all three editable", () => {
    renderDialog();

    fillMoney("cash-sales", "60");
    const total = moneyInput("total-sales");
    fireEvent.change(total, { target: { value: "100" } });
    fireEvent.blur(total);

    expect(moneyInput("card-sales").value).toBe("40");
    expect(moneyInput("total-sales").value).toBe("100");
    // All three Z fields stay editable; cash/card edits re-sync the total.
    expect(moneyInput("total-sales").disabled).toBe(false);
    fillMoney("cash-sales", "70");
    expect(moneyInput("total-sales").value).toBe("110");
  });

  it("back-derives cash below zero on a day that paid back more than it took", () => {
    renderDialog();
    fillMoney("card-sales", "50");
    const total = moneyInput("total-sales");
    fireEvent.change(total, { target: { value: "30" } });
    fireEvent.blur(total);
    expect([moneyInput("cash-sales").value, moneyInput("total-sales").value]).toEqual(["-20", "30"]);
  });

  it("hides the org-wide sales comparison and warning prediction in multi-location orgs", async () => {
    locations = [
      { publicId: "LOC-1", name: "Main store", code: null, isDefault: true },
      { publicId: "LOC-2", name: "Harbour kiosk", code: null, isDefault: false },
    ];
    renderDialog();
    // Once the dialog has read the business's locations.
    await pickLocation();

    // Expected sales values for today are NOT shown beside the inputs.
    expect(screen.queryByText("\u20ac100.00")).not.toBeInTheDocument();
    expect(screen.queryByText("\u20ac40.00")).not.toBeInTheDocument();

    // A mismatching day records server warnings, but the dialog stays quiet.
    fillMoney("cash-sales", "60");
    fillMoney("card-sales", "60");
    fillMoney("closing-cash", "110");
    expect(
      screen.queryByText(/Saving will record/),
    ).not.toBeInTheDocument();

    // Per-register drawer arithmetic stays: 50 + 60 = 110 counted → balanced.
    expect(screen.getByText("Balanced")).toBeInTheDocument();
  });

  it("autofills counted cash from the measured daily income", () => {
    renderDialog();

    // Worked example: opening 100, Z cash 31, card 39; measured income 89
    // (Z total 70 + 19 unregistered) → drawer = 100 + 89 − 39 = 150.
    fillMoney("opening-cash", "100");
    fillMoney("cash-sales", "31");
    fillMoney("card-sales", "39");
    const measured = moneyInput("measured-income");
    fireEvent.change(measured, { target: { value: "89" } });

    expect(moneyInput("closing-cash").value).toBe("150");
    // The field keeps its value and re-derives when its inputs change.
    expect(measured.value).toBe("89");
    fillMoney("card-sales", "44");
    expect(moneyInput("closing-cash").value).toBe("145");
  });

  it("takes a day that paid back more than it took in", async () => {
    renderDialog();
    await pickLocation();
    fillMoney("cash-sales", "-12");
    fillMoney("card-sales", "0");
    fillMoney("closing-cash", "38");
    fireEvent.click(screen.getByRole("button", { name: /Close the register/ }));
    await waitFor(() => expect(saves()).toEqual([expect.objectContaining({ cashSales: -12, totalSales: -12, closingCash: 38 })]));
  });

  it("submits the full payload including locationId", async () => {
    renderDialog();

    await pickLocation();
    fillMoney("cash-sales", "60");
    fillMoney("card-sales", "40");
    fillMoney("closing-cash", "110");

    fireEvent.click(
      screen.getByRole("button", { name: /Close the register/ }),
    );

    await waitFor(() =>
      expect(saves()).toEqual([
        expect.objectContaining({
          date: today,
          locationId: "LOC-1",
          openingCash: 50,
          cashSales: 60,
          cardSales: 40,
          totalSales: 100,
          closingCash: 110,
        }),
      ]),
    );
  });

  it("sends the default location it shows when none was picked", async () => {
    locations = [{ publicId: "LOC-1", name: "Main store", code: null, isDefault: true }];
    renderDialog();

    await waitFor(() => expect(screen.getByRole("combobox", { name: /^Location/ })).toHaveTextContent("Main store"));
    fillMoney("cash-sales", "60");
    fillMoney("card-sales", "40");
    fillMoney("closing-cash", "110");
    fireEvent.click(screen.getByRole("button", { name: /Close the register/ }));

    await waitFor(() => expect(saves()[0]).toMatchObject({ locationId: "LOC-1" }));
  });
});
