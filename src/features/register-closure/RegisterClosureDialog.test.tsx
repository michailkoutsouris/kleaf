import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { format } from "date-fns";

import RegisterClosureDialog, {
  type RegisterClosureReconciliationData,
  type RegisterClosureRecord,
} from "./RegisterClosureDialog";
import { setLanguage } from "@/lib/i18n";

const { toastSpy, saveRegisterClosureSpy } = vi.hoisted(() => ({
  toastSpy: vi.fn(),
  saveRegisterClosureSpy: vi.fn(),
}));

vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({ currencyCode: "EUR" }),
}));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastSpy(...args) }));

// The location picker reads its list through useRpcQuery; this focused test has no QueryClient.
const locationList = vi.hoisted(() => ({
  rows: [{ publicId: "LOC-1", name: "Main store", code: null, isDefault: false }],
}));
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: () => ({ data: locationList.rows }),
}));

vi.mock("@/features/locations/LocationDialog", () => ({
  LocationDialog: () => null,
}));

vi.mock("./register-closures-storage", async () => {
  const actual =
    await vi.importActual<typeof import("./register-closures-storage")>("./register-closures-storage");
  return { ...actual, saveRegisterClosure: saveRegisterClosureSpy };
});

const today = format(new Date(), "yyyy-MM-dd");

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
  notes: undefined,
  version: 1,
  deletedAt: null,
  updatedAt: null,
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

const moneyInput = (id: string): HTMLInputElement => {
  // Field ids carry a useId prefix; match the stable suffix.
  const input = document.querySelector(`[id$="-${id}"]`);
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`missing input #${id}`);
  }
  return input;
};

const pickLocation = async () => {
  fireEvent.click(screen.getByRole("combobox", { name: /^Location/ }));
  fireEvent.click(await screen.findByRole("option", { name: /Main store/ }));
};

const fillMoney = (id: string, value: string) => {
  fireEvent.change(moneyInput(id), { target: { value } });
};

const renderDialog = (
  props: Partial<ComponentProps<typeof RegisterClosureDialog>> = {},
) =>
  render(
    <RegisterClosureDialog
      open
      onClose={vi.fn()}
      baseRegisterAmount={50}
      reconciliation={reconciliationFixture}
      {...props}
    />,
  );

describe("RegisterClosureDialog", () => {
  beforeEach(() => {
    setLanguage("en");
    toastSpy.mockReset();
    saveRegisterClosureSpy.mockReset();
    saveRegisterClosureSpy.mockResolvedValue(undefined);
  });

  it("shows today's expected values and defaults the opening float on create", () => {
    renderDialog();

    expect(moneyInput("register-closure-opening-cash").value).toBe("50");
    // Expected column, keyed by today's date: total / cash / card.
    expect(screen.getAllByText("€100.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€60.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€40.00").length).toBeGreaterThan(0);
  });

  it("shows the closure date's expected values on edit and hydrates a zero opening float", () => {
    renderDialog({ closure: closureFixture });

    // A stored opening float of 0 is a value, not an empty field.
    expect(moneyInput("register-closure-opening-cash").value).toBe("0");
    // Expected totals come from the edited closure's date, not today.
    expect(screen.getAllByText("€200.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€150.00").length).toBeGreaterThan(0);
  });

  it("shows a live drawer variance with the Over/Short/Balanced badge and To bank", () => {
    renderDialog();

    fillMoney("register-closure-cash-sales", "60");
    fillMoney("register-closure-card-sales", "40");
    fillMoney("register-closure-closing-cash", "100");

    // Expected drawer = 50 opening + 60 declared cash = 110; counted 100.
    expect(screen.getByText("Short")).toBeInTheDocument();
    expect(screen.getByText("-€10.00")).toBeInTheDocument();
    expect(screen.getByText("To bank:", { exact: false })).toBeInTheDocument();

    fillMoney("register-closure-closing-cash", "110");
    expect(screen.getByText("Balanced")).toBeInTheDocument();
    expect(screen.queryByText("Short")).not.toBeInTheDocument();
  });

  it("predicts the reconciliation warnings the save will record", () => {
    renderDialog();

    // Declared 120 total vs expected 100 → sales + card mismatches; drawer
    // balanced (50 + 60 = 110... closing 110 vs opening + expected cash 110).
    fillMoney("register-closure-cash-sales", "60");
    fillMoney("register-closure-card-sales", "60");
    fillMoney("register-closure-closing-cash", "110");

    expect(
      screen.getByText("Saving will record 2 reconciliation warnings"),
    ).toBeInTheDocument();
  });

  it("blocks submit without a location", async () => {
    renderDialog();

    fillMoney("register-closure-cash-sales", "60");
    fillMoney("register-closure-card-sales", "40");
    fillMoney("register-closure-closing-cash", "110");

    fireEvent.click(
      screen.getByRole("button", { name: /Add Register Closure/ }),
    );

    // The reason sits where the location is picked, not in a toast.
    expect(await screen.findByText("Location is required")).toBeInTheDocument();
    expect(toastSpy).not.toHaveBeenCalled();
    expect(saveRegisterClosureSpy).not.toHaveBeenCalled();
  });

  it("requires a note when the drawer variance is €1 or more", async () => {
    renderDialog();

    await pickLocation();
    fillMoney("register-closure-cash-sales", "60");
    fillMoney("register-closure-card-sales", "40");
    // Variance −10 vs opening + declared cash → note required.
    fillMoney("register-closure-closing-cash", "100");

    fireEvent.click(
      screen.getByRole("button", { name: /Add Register Closure/ }),
    );

    await waitFor(() => {
      expect(
        screen.getByText("Add a note explaining the cash drawer difference"),
      ).toBeInTheDocument();
    });
    expect(saveRegisterClosureSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), {
      target: { value: "Cash drop to the safe at noon" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Add Register Closure/ }),
    );

    await waitFor(() => {
      expect(saveRegisterClosureSpy).toHaveBeenCalled();
    });
  });

  it("back-derives the missing tender from a typed total, keeping all three editable", () => {
    renderDialog();

    fillMoney("register-closure-cash-sales", "60");
    const total = moneyInput("register-closure-total-sales");
    fireEvent.change(total, { target: { value: "100" } });
    fireEvent.blur(total);

    expect(moneyInput("register-closure-card-sales").value).toBe("40");
    expect(moneyInput("register-closure-total-sales").value).toBe("100");
    // All three Z fields stay editable; cash/card edits re-sync the total.
    expect(moneyInput("register-closure-total-sales").disabled).toBe(false);
    fillMoney("register-closure-cash-sales", "70");
    expect(moneyInput("register-closure-total-sales").value).toBe("110");
  });

  it("hides the org-wide sales comparison and warning prediction in multi-location orgs", () => {
    renderDialog({ isMultiLocation: true });

    // Expected sales values for today are NOT shown beside the inputs.
    expect(screen.queryByText("\u20ac100.00")).not.toBeInTheDocument();
    expect(screen.queryByText("\u20ac40.00")).not.toBeInTheDocument();

    // A mismatching day records server warnings, but the dialog stays quiet.
    fillMoney("register-closure-cash-sales", "60");
    fillMoney("register-closure-card-sales", "60");
    fillMoney("register-closure-closing-cash", "110");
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
    fillMoney("register-closure-opening-cash", "100");
    fillMoney("register-closure-cash-sales", "31");
    fillMoney("register-closure-card-sales", "39");
    const measured = moneyInput("register-closure-measured-income");
    fireEvent.change(measured, { target: { value: "89" } });

    expect(moneyInput("register-closure-closing-cash").value).toBe("150");
    // The field keeps its value and re-derives when its inputs change.
    expect(measured.value).toBe("89");
    fillMoney("register-closure-card-sales", "44");
    expect(moneyInput("register-closure-closing-cash").value).toBe("145");
  });

  it("submits the full payload including locationId", async () => {
    renderDialog();

    await pickLocation();
    fillMoney("register-closure-cash-sales", "60");
    fillMoney("register-closure-card-sales", "40");
    fillMoney("register-closure-closing-cash", "110");

    fireEvent.click(
      screen.getByRole("button", { name: /Add Register Closure/ }),
    );

    await waitFor(() => {
      expect(saveRegisterClosureSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          date: today,
          locationId: "LOC-1",
          openingCash: 50,
          cashSales: 60,
          cardSales: 40,
          totalSales: 100,
          closingCash: 110,
        }),
      );
    });
  });

  it("sends the default location it shows when none was picked", async () => {
    locationList.rows = [{ publicId: "LOC-1", name: "Main store", code: null, isDefault: true }];
    try {
      renderDialog();

      expect(screen.getByRole("combobox", { name: /^Location/ })).toHaveTextContent("Main store");
      fillMoney("register-closure-cash-sales", "60");
      fillMoney("register-closure-card-sales", "40");
      fillMoney("register-closure-closing-cash", "110");
      fireEvent.click(screen.getByRole("button", { name: /Add Register Closure/ }));

      await waitFor(() => {
        expect(saveRegisterClosureSpy).toHaveBeenCalledWith(expect.objectContaining({ locationId: "LOC-1" }));
      });
    } finally {
      locationList.rows = [{ publicId: "LOC-1", name: "Main store", code: null, isDefault: false }];
    }
  });
});
