import * as React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Spy on restoreDialogFocus at the module boundary: jsdom neither moves
// focus on mousedown nor reproduces Radix's browser focus choreography, so
// asserting on document.activeElement here would test jsdom, not the guard.
// What matters is the ROUTING: a pointerdown inside a portalled popper must
// NOT trigger the focus restore; a genuine outside pointerdown must.
const restoreDialogFocusSpy = vi.fn();
vi.mock("@/components/ui/dialog", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/components/ui/dialog")>();
  return {
    ...original,
    restoreDialogFocus: (...args: Parameters<typeof original.restoreDialogFocus>) =>
      restoreDialogFocusSpy(...args),
  };
});

import { Dialog } from "@/components/ui/dialog";
import { FormDialogShell } from "@/components/ui/form-dialog-shell";

/** Radix attaches its outside-pointerdown listener a macrotask after mount. */
const afterRadixListeners = () =>
  new Promise((resolve) => setTimeout(resolve, 0));

describe("FormDialogShell outside interactions vs portalled poppers", () => {
  beforeEach(() => {
    restoreDialogFocusSpy.mockReset();
  });

  it("does not steal focus from a portalled popper (date-picker calendar)", async () => {
    // Regression: clicking a calendar day inside a dialog's date picker did
    // nothing — the popper is portalled to <body>, so the dialog treated the
    // pointerdown as "outside", yanked focus back to the pane, the popover
    // dismissed on focus-outside, and the day's click never landed. Keyboard
    // selection (no pointerdown) worked, which was the tell.
    render(
      <Dialog open onOpenChange={() => {}}>
        <FormDialogShell title="Test dialog">
          <input aria-label="name" />
        </FormDialogShell>
      </Dialog>,
    );
    await afterRadixListeners();

    // Simulate the portalled calendar: Radix mounts every popper inside
    // [data-radix-popper-content-wrapper] at document.body.
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-radix-popper-content-wrapper", "");
    const day = document.createElement("button");
    day.textContent = "10";
    wrapper.appendChild(day);
    document.body.appendChild(wrapper);

    fireEvent.pointerDown(day);

    expect(restoreDialogFocusSpy).not.toHaveBeenCalled();
    // …and the dialog stayed open (the input is still there).
    expect(screen.getByLabelText("name")).toBeInTheDocument();
  });

  it("still restores focus for a genuine outside pointerdown", async () => {
    render(
      <Dialog open onOpenChange={() => {}}>
        <FormDialogShell title="Test dialog">
          <input aria-label="name" />
        </FormDialogShell>
      </Dialog>,
    );
    await afterRadixListeners();

    const outside = document.createElement("button");
    outside.textContent = "outside";
    document.body.appendChild(outside);

    fireEvent.pointerDown(outside);

    expect(restoreDialogFocusSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("name")).toBeInTheDocument();
  });
});
