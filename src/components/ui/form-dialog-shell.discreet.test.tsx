import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { MoneyInput } from "@/components/ui/money-input";
import { XIcon } from "@/components/ui/phosphor-icons";
import { Toaster } from "@/components/ui/toaster";
import { onDiscreetOffRequest } from "@/lib/discreet-mode";
import { setDiscreet } from "@/lib/formats";
import { formatMoney } from "@/shared/currency";
import { MemoryRouter } from "react-router-dom";

const NOTICE = "Discreet mode is on";

function renderDialog(content: React.ReactNode, { sensitive = false }: { sensitive?: boolean } = {}) {
  const onCancel = vi.fn();
  render(
    <MemoryRouter>
      <Toaster />
      <Dialog open onOpenChange={() => {}}>
        <FormDialogShell title="Test dialog" sensitive={sensitive}>
          {content}
          <FormDialogFooter>
            <Button variant="outline" onClick={onCancel}>
              <XIcon />
              Cancel
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    </MemoryRouter>,
  );
  return onCancel;
}

afterEach(() => act(() => setDiscreet(false)));

describe("a dialog in discreet mode", () => {
  it("opens as usual when it holds no price, and still takes the pointer once shown", async () => {
    setDiscreet(true);
    const onCancel = renderDialog(<input aria-label="name" />);

    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.queryByText(NOTICE)).toBeNull();
    // Radix makes a modal layer take the pointer with an inline pointer-events: auto; the reveal must keep it.
    const dialog = screen.getByRole("dialog", { hidden: true });
    await waitFor(() => expect(dialog.style.getPropertyValue("opacity")).toBe(""));
    expect(dialog.style.pointerEvents).toBe("auto");
  });

  it.each([
    ["a price field", () => <MoneyInput aria-label="price" value="12" onChange={() => {}} />, false],
    ["an amount", () => <p>Total {formatMoney(12, "EUR")}</p>, false],
    ["a document, though it shows no amount yet", () => <p>Loading the invoice</p>, true],
  ])("closes itself when it holds %s, and says how to turn the mode off", async (_what, content, sensitive) => {
    setDiscreet(true);
    const askedToTurnOff = vi.fn();
    const stop = onDiscreetOffRequest(askedToTurnOff);
    const onCancel = renderDialog(content(), { sensitive });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog", { hidden: true })).not.toBeVisible();
    (await screen.findByRole("button", { name: "Turn off discreet mode" })).click();
    await waitFor(() => expect(askedToTurnOff).toHaveBeenCalledTimes(1));
    stop();
  });

  it("closes a dialog whose amounts load after it opened", async () => {
    setDiscreet(true);
    const onCancel = vi.fn();
    const dialog = (total: string | null) => (
      <MemoryRouter>
        <Dialog open onOpenChange={() => {}}>
          <FormDialogShell title="Order">
            <p>{total ?? "Loading"}</p>
            <FormDialogFooter>
              <Button variant="outline" onClick={onCancel}>
                <XIcon />
                Cancel
              </Button>
            </FormDialogFooter>
          </FormDialogShell>
        </Dialog>
      </MemoryRouter>
    );
    const { rerender } = render(dialog(null));
    expect(onCancel).not.toHaveBeenCalled();

    rerender(dialog(formatMoney(40, "EUR")));
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
  });

  it("leaves every dialog alone while the mode is off", () => {
    const onCancel = renderDialog(<MoneyInput aria-label="price" value="12" onChange={() => {}} />, { sensitive: true });

    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeVisible();
  });
});
