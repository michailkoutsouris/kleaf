import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { MoneyInput } from "@/components/ui/money-input";
import { XIcon } from "@/components/ui/phosphor-icons";
import { Toaster } from "@/components/ui/toaster";
import { onDiscreetOffRequest } from "@/lib/discreet-mode";
import { setDiscreet } from "@/lib/formats";
import { MemoryRouter } from "react-router-dom";

const NOTICE = "Discreet mode is on";

function dialog(onCancel: () => void, showsMoney: boolean) {
  return (
    <MemoryRouter>
      <Toaster />
      <FormDialogShell open onClose={onCancel} title="Test dialog" showsMoney={showsMoney}>
        <MoneyInput aria-label="price" value="12" onChange={() => {}} />
        <FormDialogFooter>
          <Button variant="outline" onClick={onCancel}>
            <XIcon />
            Cancel
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </MemoryRouter>
  );
}

afterEach(() => act(() => setDiscreet(false)));

describe("a dialog in discreet mode", () => {
  it("opens as usual when it does not show money", () => {
    setDiscreet(true);
    const onCancel = vi.fn();
    render(dialog(onCancel, false));

    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("is never drawn when it shows money, closes itself and says how to turn the mode off", async () => {
    setDiscreet(true);
    const askedToTurnOff = vi.fn();
    const stop = onDiscreetOffRequest(askedToTurnOff);
    const onCancel = vi.fn();
    render(dialog(onCancel, true));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onCancel).toHaveBeenCalledTimes(1);
    (await screen.findByRole("button", { name: "Turn off discreet mode" })).click();
    await waitFor(() => expect(askedToTurnOff).toHaveBeenCalledTimes(1));
    stop();
  });

  it("closes a dialog with money that is open when the mode turns on", () => {
    const onCancel = vi.fn();
    render(dialog(onCancel, true));
    expect(screen.getByRole("dialog")).toBeVisible();

    act(() => setDiscreet(true));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("leaves every dialog alone while the mode is off", () => {
    const onCancel = vi.fn();
    render(dialog(onCancel, true));

    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeVisible();
  });
});
