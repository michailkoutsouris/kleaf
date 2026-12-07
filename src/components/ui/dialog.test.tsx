import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { describe, expect, it } from "vitest";

import { Dialog, DialogOpenContext, DialogTrigger, useFrozenWhileClosing } from "@/components/ui/dialog";

function Probe({ text }: { text: string }) {
  return <p>{useFrozenWhileClosing(text)}</p>;
}

const at = (open: boolean, text: string) => (
  <DialogOpenContext.Provider value={open}>
    <Probe text={text} />
  </DialogOpenContext.Provider>
);

describe("useFrozenWhileClosing", () => {
  // The data is gone the moment the dialog closes; its exit animation must not show the empty state.
  it("keeps the last open content while the dialog animates out, and follows it again once reopened", () => {
    const view = render(at(true, "Acme"));
    view.rerender(at(false, "No data"));
    expect(screen.getByText("Acme")).toBeInTheDocument();
    view.rerender(at(true, "Beta"));
    expect(screen.getByText("Beta")).toBeInTheDocument();
  });
});

function OpenProbe() {
  return <span data-testid="open">{String(React.useContext(DialogOpenContext))}</span>;
}

describe("Dialog", () => {
  it("tells its content whether it is open even when nobody controls it", async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger>Open</DialogTrigger>
        <OpenProbe />
      </Dialog>,
    );
    expect(screen.getByTestId("open")).toHaveTextContent("false");
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByTestId("open")).toHaveTextContent("true");
  });
});
