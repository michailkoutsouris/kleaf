import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { PencilIcon } from "@/components/ui/phosphor-icons";
import { TooltipLayer } from "@/components/ui/tooltip-layer";

describe("TooltipLayer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const renderButton = () =>
    render(
      <>
        <TooltipLayer />
        <Button size="icon" aria-label="Edit customer">
          <PencilIcon />
        </Button>
        <Button>Save</Button>
      </>,
    );

  it("names an icon-only button after the pointer rests on it, and leaves with the pointer", () => {
    renderButton();
    const edit = screen.getByRole("button", { name: "Edit customer" });

    fireEvent.pointerOver(edit);
    expect(screen.queryByText("Edit customer")).toBeNull(); // not before the delay

    act(() => void vi.advanceTimersByTime(500));
    expect(screen.getByText("Edit customer")).toBeInTheDocument();

    fireEvent.pointerOver(document.body);
    expect(screen.queryByText("Edit customer")).toBeNull();
  });

  it("gives a button with a visible label no tooltip", () => {
    renderButton();
    fireEvent.pointerOver(screen.getByRole("button", { name: "Save" }));
    act(() => void vi.advanceTimersByTime(500));
    expect(document.querySelector("[data-kleaf-tip]")).toBeNull();
  });

  it("leaves on Escape and on a press", () => {
    renderButton();
    const edit = screen.getByRole("button", { name: "Edit customer" });

    fireEvent.pointerOver(edit);
    act(() => void vi.advanceTimersByTime(500));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(document.querySelector("[data-kleaf-tip]")).toBeNull();

    fireEvent.pointerOver(document.body);
    fireEvent.pointerOver(edit);
    act(() => void vi.advanceTimersByTime(500));
    expect(document.querySelector("[data-kleaf-tip]")).not.toBeNull();
    fireEvent.pointerDown(edit);
    expect(document.querySelector("[data-kleaf-tip]")).toBeNull();
  });
});

describe("Button states", () => {
  it("shows a spinner, reports busy and refuses a second click while loading", () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        <PencilIcon />
        Save
      </Button>,
    );
    // The button keeps its own label; the spinner takes the icon's place.
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    expect(save).toHaveAttribute("aria-busy", "true");
    expect(save.querySelector("[data-loading-spinner]")).not.toBeNull();
    fireEvent.click(save);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("shows the caller's loading label in place of its own", () => {
    render(<Button loading loadingLabel="Saving…">Save</Button>);
    expect(screen.getByRole("button", { name: "Saving…" })).toHaveTextContent("Saving…");
  });
});
