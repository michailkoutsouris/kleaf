import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { DialogSidecarHost } from "@/components/ui/dialog-sidecar";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";

function renderHost() {
  render(
    <DialogSidecarHost
      open
      onOpenChange={() => {}}
      actions={[
        {
          id: "supplier",
          label: "New supplier",
          render: ({ close }) => (
            <FormDialogShell title="Supplier pane">
              <FormDialogFooter>
                <Button variant="outline" onClick={close}>Cancel</Button>
              </FormDialogFooter>
            </FormDialogShell>
          ),
        },
      ]}
    >
      <FormDialogShell title="Host pane">
        <div>Host body</div>
      </FormDialogShell>
    </DialogSidecarHost>,
  );
}

describe("DialogSidecarHost related pane", () => {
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

describe("DialogSidecarHost menu action", () => {
  it("opens the record's actions as a menu, and a pick that needs input opens the pane", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    const { CheckIcon: Check, WalletIcon: Wallet } = await import("@/components/ui/phosphor-icons");
    const user = userEvent.setup();
    const ran: string[] = [];
    render(
      <DialogSidecarHost
        open
        onOpenChange={() => {}}
        actions={[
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
            render: () => <FormDialogShell title="Amount pane"><div /></FormDialogShell>,
          },
        ]}
      >
        <FormDialogShell title="Host pane">
          <div>Host body</div>
        </FormDialogShell>
      </DialogSidecarHost>,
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
