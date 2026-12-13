import * as React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import {
  FormDialogFooter,
  FormDialogShell,
  SaveButton,
} from "@/components/ui/form-dialog-shell";
import { XIcon } from "@/components/ui/phosphor-icons";

function Shell({
  title = "Test dialog",
  open = true,
  onClose,
  onSubmit,
  submitDisabled = false,
  field = "name",
}: {
  title?: string;
  open?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  submitDisabled?: boolean;
  field?: string;
}) {
  return (
    <FormDialogShell open={open} onClose={onClose} title={title}>
      <input aria-label={field} />
      <textarea aria-label={`${field}-notes`} />
      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          <XIcon />
          Cancel
        </Button>
        <SaveButton onClick={onSubmit} disabled={submitDisabled}>
          Save
        </SaveButton>
      </FormDialogFooter>
    </FormDialogShell>
  );
}

function renderShell({ submitDisabled = false }: { submitDisabled?: boolean } = {}) {
  const onClose = vi.fn();
  const onSubmit = vi.fn();
  const view = render(<Shell onClose={onClose} onSubmit={onSubmit} submitDisabled={submitDisabled} />);
  return { onClose, onSubmit, view };
}

const blurToBody = () => {
  (document.activeElement as HTMLElement | null)?.blur?.();
  expect([document.body, document.documentElement, null]).toContain(document.activeElement);
};

describe("FormDialogShell keyboard actions", () => {
  it("closes through onClose from the corner button", () => {
    const { onClose, onSubmit } = renderShell();
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("renders no key badges on the footer buttons", () => {
    renderShell();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveTextContent(/^Cancel$/);
    expect(screen.getByRole("button", { name: "Save" })).toHaveTextContent(/^Save$/);
  });

  it("closes on Escape, never pressing a leading Delete", () => {
    const onDelete = vi.fn();
    const onClose = vi.fn();
    render(
      <FormDialogShell open onClose={onClose} title="Test dialog">
        <input aria-label="name" />
        <FormDialogFooter>
          <Button type="button" variant="danger" className="mr-auto" onClick={onDelete}>
            Delete
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save</Button>
        </FormDialogFooter>
      </FormDialogShell>,
    );

    fireEvent.keyDown(screen.getByLabelText("name"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("submits on Enter from a text input", () => {
    const { onSubmit, onClose } = renderShell();
    fireEvent.keyDown(screen.getByLabelText("name"), { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not hijack Enter inside a textarea", () => {
    const { onSubmit } = renderShell();
    fireEvent.keyDown(screen.getByLabelText("name-notes"), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("does not submit on Enter while the submit button is disabled", () => {
    const { onSubmit } = renderShell({ submitDisabled: true });
    fireEvent.keyDown(screen.getByLabelText("name"), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("leaves Enter to a control that handled it itself", () => {
    const { onSubmit } = renderShell();
    const input = screen.getByLabelText("name");
    input.addEventListener("keydown", (event) => event.preventDefault());
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("FormDialogShell with focus lost", () => {
  it("closes on Escape when focus was lost to <body> (outside click)", () => {
    const { onClose } = renderShell();
    blurToBody();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("presses the submit button on Enter when focus was lost to <body>", () => {
    const { onSubmit, onClose } = renderShell();
    blurToBody();
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not submit while the submit button is disabled", () => {
    const { onSubmit } = renderShell({ submitDisabled: true });
    blurToBody();
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("gives keys to the front dialog when several are open", () => {
    const first = { onClose: vi.fn(), onSubmit: vi.fn() };
    const second = { onClose: vi.fn(), onSubmit: vi.fn() };
    render(
      <>
        <Shell title="First dialog" field="first-field" {...first} />
        <Shell title="Second dialog" field="second-field" {...second} />
      </>,
    );
    blurToBody();

    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(second.onSubmit).toHaveBeenCalledTimes(1);
    expect(first.onSubmit).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(second.onClose).toHaveBeenCalledTimes(1);
    expect(first.onClose).not.toHaveBeenCalled();
  });

  it("gives Enter to the dialog that holds focus, even when it is not the front one", () => {
    const first = { onClose: vi.fn(), onSubmit: vi.fn() };
    const second = { onClose: vi.fn(), onSubmit: vi.fn() };
    render(
      <>
        <Shell title="First dialog" field="first-field" {...first} />
        <Shell title="Second dialog" field="second-field" {...second} />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText("first-field"), { key: "Enter" });
    expect(first.onSubmit).toHaveBeenCalledTimes(1);
    expect(second.onSubmit).not.toHaveBeenCalled();
  });

  it("keeps Enter native on a focused button outside all dialogs", () => {
    const { onSubmit } = renderShell();
    const arrow = document.createElement("button");
    document.body.appendChild(arrow);
    arrow.focus();
    fireEvent.keyDown(arrow, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
    arrow.remove();
  });

  it("leaves Enter to an open popper (dropdown, date picker)", () => {
    const { onSubmit } = renderShell();
    const popper = document.createElement("div");
    popper.setAttribute("data-radix-popper-content-wrapper", "");
    document.body.appendChild(popper);

    fireEvent.keyDown(screen.getByLabelText("name"), { key: "Enter" });
    blurToBody();
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
    popper.remove();
  });

  it("leaves Enter to a select whose list is gone by the time the key arrives", () => {
    const { onSubmit } = renderShell();
    blurToBody();
    const popper = document.createElement("div");
    popper.setAttribute("data-radix-popper-content-wrapper", "");
    const option = document.createElement("div");
    option.setAttribute("role", "option");
    popper.appendChild(option);
    document.body.appendChild(popper);
    // A Radix Select takes its list down while the key is still on its way up.
    popper.addEventListener("keydown", () => popper.remove());
    fireEvent.keyDown(option, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("stops taking keys once it is closed", () => {
    const { onSubmit, onClose, view } = renderShell();
    view.rerender(<Shell open={false} onClose={onClose} onSubmit={onSubmit} />);
    blurToBody();
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("closes only the front dialog when its Escape unmounts it", () => {
    const behind = { onClose: vi.fn(), onSubmit: vi.fn() };

    function FrontDialog() {
      const [open, setOpen] = React.useState(true);
      if (!open) return null;
      return <Shell title="Front dialog" field="front-field" onClose={() => setOpen(false)} onSubmit={() => {}} />;
    }

    render(
      <>
        <Shell title="Behind dialog" field="behind-field" {...behind} />
        <FrontDialog />
      </>,
    );

    const frontField = screen.getByLabelText("front-field");
    frontField.focus();
    fireEvent.keyDown(frontField, { key: "Escape" });

    expect(screen.queryByLabelText("front-field")).toBeNull();
    expect(behind.onClose).not.toHaveBeenCalled();
    expect(behind.onSubmit).not.toHaveBeenCalled();
  });

  it("closes a dismissable dialog with quick-add buttons on Escape, from the pane or from <body>", () => {
    const onClose = vi.fn();
    render(
      <FormDialogShell
        open
        onClose={onClose}
        title="View dialog"
        allowDismiss
        quickAdd={[{ id: "related", label: "Related", render: () => null }]}
      >
        <div>Read-only content</div>
        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            <XIcon />
            Close
          </Button>
        </FormDialogFooter>
      </FormDialogShell>,
    );

    blurToBody();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    const paneButton = screen.getByRole("button", { name: "Close" });
    paneButton.focus();
    fireEvent.keyDown(screen.getByText("Read-only content"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
