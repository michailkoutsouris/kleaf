import * as React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DialogSidecarHost } from "@/components/ui/dialog-sidecar";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { XIcon } from "@/components/ui/phosphor-icons";

function renderShell({
  onCancel = vi.fn(),
  onSubmit = vi.fn(),
  submitDisabled = false,
}: {
  onCancel?: () => void;
  onSubmit?: () => void;
  submitDisabled?: boolean;
} = {}) {
  render(
    <Dialog open onOpenChange={() => {}}>
      <FormDialogShell title="Test dialog">
        <input aria-label="name" />
        <textarea aria-label="notes" />
        <FormDialogFooter>
          <Button variant="outline" onClick={onCancel}>
            <XIcon />
            Cancel
          </Button>
          <Button onClick={onSubmit} disabled={submitDisabled}>
            Save
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>,
  );
  return { onCancel, onSubmit };
}

describe("FormDialogShell keyboard actions", () => {
  it("uses the same cancel handler for the header close button", () => {
    const { onCancel, onSubmit } = renderShell();
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("tags cancel and submit for keyboard routing without rendering badges", () => {
    renderShell();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const submit = screen.getByRole("button", { name: "Save" });

    expect(cancel).toHaveAttribute("data-dialog-cancel");
    expect(submit).toHaveAttribute("data-dialog-submit");
    expect(cancel.querySelector("kbd")).toBeNull();
    expect(submit.querySelector("kbd")).toBeNull();
  });

  it("keeps Escape on Cancel when a destructive ghost action leads the footer", () => {
    const onDelete = vi.fn();
    const onCancel = vi.fn();
    render(
      <Dialog open onOpenChange={() => {}}>
        <FormDialogShell title="Test dialog">
          <input aria-label="name" />
          <FormDialogFooter>
            <Button variant="ghost" className="mr-auto" onClick={onDelete}>
              Delete
            </Button>
            <Button variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button>Save</Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>,
    );

    expect(screen.getByRole("button", { name: "Delete" })).not.toHaveAttribute("data-dialog-cancel");
    fireEvent.keyDown(screen.getByLabelText("name"), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("submits on Enter from a text input", () => {
    const { onSubmit, onCancel } = renderShell();
    fireEvent.keyDown(screen.getByLabelText("name"), { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("does not hijack Enter inside a textarea", () => {
    const { onSubmit } = renderShell();
    fireEvent.keyDown(screen.getByLabelText("notes"), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("does not submit on Enter while the submit button is disabled", () => {
    const { onSubmit } = renderShell({ submitDisabled: true });
    fireEvent.keyDown(screen.getByLabelText("name"), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("cancels on Escape", () => {
    const { onCancel, onSubmit } = renderShell();
    fireEvent.keyDown(screen.getByLabelText("name"), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("FormDialogShell focus-lost keyboard fallback", () => {
  const blurToBody = () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    expect([document.body, document.documentElement, null]).toContain(
      document.activeElement,
    );
  };

  it("routes Escape to Cancel when focus was lost to <body> (outside click)", () => {
    const { onCancel } = renderShell();
    blurToBody();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("routes Enter to the submit button when focus was lost to <body>", () => {
    const { onSubmit, onCancel } = renderShell();
    blurToBody();

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("does not fire the fallback while the submit button is disabled", () => {
    const { onSubmit } = renderShell({ submitDisabled: true });
    blurToBody();

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("routes keys to the LAST open pane when several dialogs are open", () => {
    // Approximates the sidecar/nested-dialog stacking: the pane that comes
    // later in the DOM is the front dialog and must win.
    const first = { onCancel: vi.fn(), onSubmit: vi.fn() };
    const second = { onCancel: vi.fn(), onSubmit: vi.fn() };
    render(
      <>
        <Dialog open onOpenChange={() => {}}>
          <FormDialogShell title="First dialog">
            <input aria-label="first-field" />
            <FormDialogFooter>
              <Button variant="outline" onClick={first.onCancel}>
                <XIcon />
                Cancel
              </Button>
              <Button onClick={first.onSubmit}>Save</Button>
            </FormDialogFooter>
          </FormDialogShell>
        </Dialog>
        <Dialog open onOpenChange={() => {}}>
          <FormDialogShell title="Second dialog">
            <input aria-label="second-field" />
            <FormDialogFooter>
              <Button variant="outline" onClick={second.onCancel}>
                <XIcon />
                Cancel
              </Button>
              <Button onClick={second.onSubmit}>Save</Button>
            </FormDialogFooter>
          </FormDialogShell>
        </Dialog>
      </>,
    );
    blurToBody();

    fireEvent.keyDown(window, { key: "Enter" });
    expect(second.onSubmit).toHaveBeenCalledTimes(1);
    expect(first.onSubmit).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(second.onCancel).toHaveBeenCalledTimes(1);
    expect(first.onCancel).not.toHaveBeenCalled();
  });

  it("stays quiet while focus is inside a pane (pane handler owns the key)", () => {
    const { onSubmit } = renderShell();
    screen.getByLabelText("name").focus();

    // Dispatch at window WITHOUT bubbling from the pane: the fallback must not
    // act because focus is inside a dialog pane.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("acts when focus sits on a NON-pane container element (the sidecar-gap case)", () => {
    // modal={false}: disable Radix's focus trap so the test can park focus on
    // an outside container. In the real sidecar the container is INSIDE the
    // trap (it is the Content element), so focusing it sticks there too.
    const onCancel = vi.fn();
    const onSubmit = vi.fn();
    render(
      <Dialog open modal={false} onOpenChange={() => {}}>
        <FormDialogShell title="Gap dialog">
          <input aria-label="gap-name" />
          <FormDialogFooter>
            <Button variant="outline" onClick={onCancel}>
              <XIcon />
              Cancel
            </Button>
            <Button onClick={onSubmit}>Save</Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>,
    );
    // A click-focusable wrapper that is NOT a pane — like the sidecar's
    // DialogPrimitive.Content flex container (tabindex=-1 via Radix FocusScope).
    const container = document.createElement("div");
    container.tabIndex = -1;
    document.body.appendChild(container);
    container.focus();
    expect(document.activeElement).toBe(container);

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);

    container.focus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);

    container.remove();
  });

  it("keeps Enter native on a focused button outside all panes (edge arrows)", () => {
    const { onSubmit } = renderShell();
    const arrow = document.createElement("button");
    document.body.appendChild(arrow);
    arrow.focus();

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();

    arrow.remove();
  });

  it("leaves Escape to an open popper (dropdown/date-picker) on both paths", () => {
    const { onCancel } = renderShell();
    const popper = document.createElement("div");
    popper.setAttribute("data-radix-popper-content-wrapper", "");
    document.body.appendChild(popper);

    // Pane path: focus inside the pane.
    fireEvent.keyDown(screen.getByLabelText("name"), { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();

    // Fallback path: focus lost to body.
    (document.activeElement as HTMLElement | null)?.blur?.();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();

    popper.remove();
  });

  it("leaves Escape and Enter to a select whose list is gone by the time the key arrives", () => {
    const { onCancel, onSubmit } = renderShell();
    // Focus sat in the list, which is not in the pane; once the list goes, it falls to <body>.
    (document.activeElement as HTMLElement | null)?.blur?.();
    for (const key of ["Escape", "Enter"]) {
      const popper = document.createElement("div");
      popper.setAttribute("data-radix-popper-content-wrapper", "");
      const option = document.createElement("div");
      option.setAttribute("role", "option");
      popper.appendChild(option);
      document.body.appendChild(popper);
      // A Radix Select takes its list down while the key is still on its way up.
      popper.addEventListener("keydown", () => popper.remove());
      fireEvent.keyDown(option, { key });
    }
    expect(onCancel).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("does not route keys to a pane inside a closing ancestor (exit animation)", () => {
    const { onSubmit } = renderShell();
    // Simulate the sidecar host mid exit-animation: the pane says "open" but
    // an ancestor (the Radix Content wrapper) is already "closed". Stamp an
    // EXISTING ancestor rather than re-parenting React-owned nodes.
    const pane = document.querySelector<HTMLElement>(
      '[data-kleaf-dialog-content="true"]',
    );
    expect(pane).not.toBeNull();
    const wrapper = pane!.parentElement!;
    wrapper.setAttribute("data-state", "closed");

    (document.activeElement as HTMLElement | null)?.blur?.();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();

    wrapper.removeAttribute("data-state");
  });

  it("never handles one keydown twice when acting unmounts the front pane", () => {
    // The live-caught sidecar race: Escape → the front pane's handler clicks
    // its Cancel → React flushes the close synchronously → the pane unmounts
    // and focus falls to <body> — while the SAME keydown keeps bubbling to
    // window. Without the handled-stamp, the fallback re-evaluated the changed
    // DOM and closed the dialog BEHIND as well.
    const behind = { onCancel: vi.fn(), onSubmit: vi.fn() };

    function FrontDialog() {
      const [open, setOpen] = React.useState(true);
      if (!open) return null;
      return (
        <Dialog open onOpenChange={() => {}}>
          <FormDialogShell title="Front dialog">
            <input aria-label="front-field" />
            <FormDialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                <XIcon />
                Cancel
              </Button>
              <Button onClick={() => {}}>Save</Button>
            </FormDialogFooter>
          </FormDialogShell>
        </Dialog>
      );
    }

    render(
      <>
        <Dialog open onOpenChange={() => {}}>
          <FormDialogShell title="Behind dialog">
            <input aria-label="behind-field" />
            <FormDialogFooter>
              <Button variant="outline" onClick={behind.onCancel}>
                <XIcon />
                Cancel
              </Button>
              <Button onClick={behind.onSubmit}>Save</Button>
            </FormDialogFooter>
          </FormDialogShell>
        </Dialog>
        <FrontDialog />
      </>,
    );

    const frontField = screen.getByLabelText("front-field");
    frontField.focus();
    fireEvent.keyDown(frontField, { key: "Escape" });

    // The front dialog closed itself; the one behind must be untouched.
    expect(screen.queryByLabelText("front-field")).toBeNull();
    expect(behind.onCancel).not.toHaveBeenCalled();
    expect(behind.onSubmit).not.toHaveBeenCalled();
  });

  it("routes Escape through the pane's own Close for allowDismiss panes in a sidecar", () => {
    // The quotes view-dialog case: a dismissable pane inside a sidecar host.
    // The host hard-blocks Radix's Root-level Escape (it would tear down every
    // pane), so deferring to Radix swallowed the key entirely — the pane must
    // route Escape through its own Close button instead.
    const onClose = vi.fn();
    render(
      <DialogSidecarHost open onOpenChange={() => {}} actions={[]}>
        <FormDialogShell title="View dialog" allowDismiss>
          <div>Read-only content</div>
          <FormDialogFooter>
            <Button variant="outline" onClick={onClose}>
              <XIcon />
              Close
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </DialogSidecarHost>,
    );

    // Focus lost to the container/body — the universal fallback must route it.
    (document.activeElement as HTMLElement | null)?.blur?.();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    // And via the pane path too (focus inside the pane).
    const paneButton = screen.getByRole("button", { name: "Close" });
    paneButton.focus();
    fireEvent.keyDown(screen.getByText("Read-only content"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("stays quiet when focus is inside a CLOSING pane (no leak to the pane behind)", () => {
    const { onSubmit } = renderShell();
    // A nested confirmation mid exit-animation still owns its keys: its pane
    // marker is present but data-state is "closed", focus still on its button.
    const closingPane = document.createElement("div");
    closingPane.setAttribute("data-kleaf-dialog-content", "true");
    closingPane.setAttribute("data-state", "closed");
    const btn = document.createElement("button");
    closingPane.appendChild(btn);
    document.body.appendChild(closingPane);
    btn.focus();

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();

    closingPane.remove();
  });
});
