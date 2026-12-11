import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { IdlePeriodSettingsCard } from "@/components/settings/IdlePeriodSettingsCard";
import type { KleafDesktop } from "@/shared/desktop-contract";

// jsdom lacks the pointer-capture methods Radix Select calls.
beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
  });
});

const toast = vi.fn();
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

/** The preload API (desktop/preload.ts) holding `saved` minutes. */
function fakeDesktop(saved: number, reply = { status: 200, body: null as unknown }) {
  return {
    idlePeriod: vi.fn(async () => saved),
    setIdlePeriod: vi.fn(async () => reply),
  } as unknown as KleafDesktop & { setIdlePeriod: ReturnType<typeof vi.fn> };
}

describe("Idle period setting", () => {
  it("shows the saved idle period and saves the one picked from the offered periods", async () => {
    const user = userEvent.setup();
    const api = fakeDesktop(15);
    render(<IdlePeriodSettingsCard api={api} />);

    const select = screen.getByRole("combobox", { name: "Idle period" });
    await waitFor(() => expect(select).toHaveTextContent("15 minutes"));
    await user.click(select);
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "1 minute",
      "5 minutes",
      "10 minutes",
      "15 minutes",
      "30 minutes",
      "1 hour",
    ]);
    await user.click(screen.getByRole("option", { name: "5 minutes" }));

    expect(api.setIdlePeriod).toHaveBeenCalledWith(5);
    await waitFor(() => expect(select).toHaveTextContent("5 minutes"));
  });

  it("keeps the saved idle period on screen and reports a refused save", async () => {
    const user = userEvent.setup();
    const api = fakeDesktop(30, { status: 400, body: { code: "VALIDATION_ERROR", message: "Choose one of the offered idle periods." } });
    render(<IdlePeriodSettingsCard api={api} />);

    const select = screen.getByRole("combobox", { name: "Idle period" });
    await waitFor(() => expect(select).toHaveTextContent("30 minutes"));
    await user.click(select);
    await user.click(screen.getByRole("option", { name: "1 hour" }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Couldn't save changes", variant: "destructive" }),
      ),
    );
    expect(select).toHaveTextContent("30 minutes");
  });
});
