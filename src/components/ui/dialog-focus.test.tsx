import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Button } from "@/components/ui/button";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";

// A pane swap unmounts what held focus (the quick-add button, or the related
// pane itself); the pane that becomes front takes focus, so Tab and typing go on there.
describe("quick-add pane focus", () => {
  it("moves focus into the related pane as it opens, and back to the host as it closes", () => {
    render(
      <FormDialogShell
        open
        onClose={() => {}}
        title="Host pane"
        quickAdd={[
          {
            id: "supplier",
            label: "New supplier",
            render: ({ close }) => (
              <FormDialogShell open onClose={close} title="Supplier pane">
                <FormDialogFooter>
                  <Button type="button" variant="outline" onClick={close}>Cancel</Button>
                </FormDialogFooter>
              </FormDialogShell>
            ),
          },
        ]}
      >
        <input aria-label="host field" />
      </FormDialogShell>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New supplier" }));
    const related = screen.getByText("Supplier pane").closest<HTMLElement>("[tabindex='-1']")!;
    expect(related.contains(document.activeElement)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    const host = screen.getByLabelText("host field").closest<HTMLElement>("[tabindex='-1']")!;
    expect(host.contains(document.activeElement)).toBe(true);
  });
});
