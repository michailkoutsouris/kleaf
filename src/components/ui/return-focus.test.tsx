import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

// A dialog opened by a plain button (no Dialog.Trigger), as the top bar's and
// a table row's actions do: closing it puts focus back on that button.
function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Add
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Add record</DialogTitle>
          <button type="button" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </DialogContent>
      </Dialog>
    </>
  );
}

describe("a dialog opened by a plain button", () => {
  it("returns focus to that button when it closes", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Add" });
    opener.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(document.activeElement).toBe(opener);
  });
});

// A table's row actions are often rendered again while the dialog is open.
function RowHarness() {
  const [open, setOpen] = useState(false);
  return (
    <table>
      <tbody>
        <tr data-row-id="CUS-1">
          <td>
            {/* A new key while open: the button the dialog was opened from is replaced. */}
            <button key={String(open)} type="button" aria-label="Edit customer" onClick={() => setOpen(true)} />
          </td>
        </tr>
        <tr>
          <td>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogContent aria-describedby={undefined}>
                <DialogTitle>Edit</DialogTitle>
              </DialogContent>
            </Dialog>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

describe("a dialog opened from a table row", () => {
  it("returns focus to the same button in that row after the row re-rendered", async () => {
    const user = userEvent.setup();
    render(<RowHarness />);
    screen.getByRole("button", { name: "Edit customer" }).focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit customer" }));
  });
});
