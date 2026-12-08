import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";

function renderHost() {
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
                <Button variant="outline" onClick={close}>Cancel</Button>
              </FormDialogFooter>
            </FormDialogShell>
          ),
        },
      ]}
    >
      <div>Host body</div>
    </FormDialogShell>,
  );
}

describe("FormDialogShell quick-add pane", () => {
  afterEach(() => vi.restoreAllMocks());

  it("unmounts at once when nothing can play the exit", () => {
    renderHost();
    fireEvent.click(screen.getByRole("button", { name: "New supplier" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Supplier pane")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New supplier" })).toBeInTheDocument();
  });

  it("plays its exit, out of the key routing, then unmounts", () => {
    // A browser: Web Animations exist and the pane has its CSS animation.
    Object.defineProperty(HTMLElement.prototype, "getAnimations", {
      configurable: true,
      value: () => [],
    });
    const realStyle = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
      const style = realStyle(el, pseudo);
      return (el as HTMLElement).classList?.contains("kleaf-sidecar-pane")
        ? ({ ...style, animationName: "kleaf-sidecar-in" } as CSSStyleDeclaration)
        : style;
    });
    try {
      renderHost();
      fireEvent.click(screen.getByRole("button", { name: "New supplier" }));
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

      const pane = document.querySelector(".kleaf-sidecar-pane")!;
      expect(pane).toHaveAttribute("data-state", "closed");
      expect(screen.getByText("Supplier pane")).toBeInTheDocument();

      fireEvent.animationEnd(pane);
      expect(screen.queryByText("Supplier pane")).not.toBeInTheDocument();
    } finally {
      delete (HTMLElement.prototype as { getAnimations?: unknown }).getAnimations;
    }
  });
});

describe("FormDialogShell quick-add host content", () => {
  it("opens a dialog inside the host pane as its own modal, only while it is open", () => {
    const Host = ({ confirmOpen }: { confirmOpen: boolean }) => (
      <FormDialogShell open onClose={() => {}} title="Host pane" quickAdd={[{ id: "x", label: "New x", render: () => null }]}>
        <div>Host body</div>
        <ConfirmDialog open={confirmOpen} onClose={() => {}} title="Remove component?" confirmLabel="Hold" confirmIcon={null} onConfirm={() => {}} />
      </FormDialogShell>
    );
    const { rerender } = render(<Host confirmOpen={false} />);
    expect(screen.queryByText("Remove component?")).not.toBeInTheDocument();
    rerender(<Host confirmOpen />);
    expect(screen.getByRole("alertdialog", { name: "Remove component?" })).toBeInTheDocument();
  });
});

describe("FormDialogShell quick-add menu action", () => {
  it("opens the record's actions as a menu, and a pick that needs input opens the pane", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    const { CheckIcon: Check, WalletIcon: Wallet } = await import("@/components/ui/phosphor-icons");
    const user = userEvent.setup();
    const ran: string[] = [];
    render(
      <FormDialogShell
        open
        onClose={() => {}}
        title="Host pane"
        quickAdd={[
          {
            id: "payment",
            label: "Manage payment",
            menu: {
              sections: [
                {
                  key: "payment",
                  options: [
                    { key: "paid", icon: Check, tone: "neutral", title: "Mark as paid", description: "" },
                    { key: "partial", icon: Wallet, tone: "neutral", title: "Mark as partially paid", description: "" },
                  ],
                },
              ],
              onAction: (key, { openPane }) => {
                ran.push(key);
                if (key === "partial") openPane();
              },
            },
            render: ({ close }) => <FormDialogShell open onClose={close} title="Amount pane"><div /></FormDialogShell>,
          },
        ]}
      >
        <div>Host body</div>
      </FormDialogShell>,
    );

    await user.click(screen.getByRole("button", { name: "Manage payment" }));
    await user.click(screen.getByRole("menuitem", { name: "Mark as paid" }));
    expect(ran).toEqual(["paid"]);
    expect(screen.queryByText("Amount pane")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Manage payment" }));
    await user.click(screen.getByRole("menuitem", { name: "Mark as partially paid" }));
    expect(ran).toEqual(["paid", "partial"]);
    expect(screen.getByText("Amount pane")).toBeInTheDocument();
  });
});
