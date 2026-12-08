import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** Radix attaches its outside-pointerdown listener a macrotask after mount. */
const afterRadixListeners = () => new Promise((resolve) => setTimeout(resolve, 0));

const outsideButton = () => {
  const outside = document.createElement("button");
  outside.textContent = "outside";
  document.body.appendChild(outside);
  return outside;
};

describe("FormDialogShell outside interactions", () => {
  it("keeps a form open on an outside click", async () => {
    const onClose = vi.fn();
    render(
      <FormDialogShell open onClose={onClose} title="Test dialog">
        <input aria-label="name" />
      </FormDialogShell>,
    );
    await afterRadixListeners();
    fireEvent.pointerDown(outsideButton());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText("name")).toBeInTheDocument();
  });

  it("closes a dismissable dialog on an outside click", async () => {
    const onClose = vi.fn();
    render(
      <FormDialogShell open onClose={onClose} title="Test dialog" allowDismiss>
        <p>Read only</p>
      </FormDialogShell>,
    );
    await afterRadixListeners();
    fireEvent.pointerDown(outsideButton());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("treats a portalled popper of the dialog (a calendar) as inside", async () => {
    // A picker's calendar is portalled to <body>, outside the dialog's DOM but
    // inside its React tree: a pointerdown on a day must not close the dialog.
    const onClose = vi.fn();
    render(
      <FormDialogShell open onClose={onClose} title="Test dialog" allowDismiss>
        <p>Read only</p>
        <Popover open>
          <PopoverTrigger>Pick a day</PopoverTrigger>
          <PopoverContent>
            <button type="button">10</button>
          </PopoverContent>
        </Popover>
      </FormDialogShell>,
    );
    await afterRadixListeners();
    fireEvent.pointerDown(screen.getByRole("button", { name: "10" }));
    expect(onClose).not.toHaveBeenCalled();
  });
});
