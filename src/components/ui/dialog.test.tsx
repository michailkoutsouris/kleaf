import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DialogOpenContext, useFrozenWhileClosing } from "@/components/ui/dialog";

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
