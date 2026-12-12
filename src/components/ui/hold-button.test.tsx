import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { HOLD_TIME } from "@/components/ui/hold-button";

describe("hold to confirm", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const onClick = vi.fn();
    render(
      <Button variant="destructive" holdToConfirm onClick={onClick}>
        Delete
      </Button>,
    );
    return { onClick, button: screen.getByRole("button") };
  };

  it("swallows a plain press from a pointer", () => {
    const { onClick, button } = setup();
    fireEvent.click(button, { detail: 1 });
    expect(onClick).not.toHaveBeenCalled();
  });

  it("confirms once Enter has been held for the hold time, and not before", () => {
    const { onClick, button } = setup();
    fireEvent.keyDown(button, { key: "Enter" });
    vi.advanceTimersByTime(HOLD_TIME - 1);
    expect(onClick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("lets go of the hold when the key comes up early", () => {
    const { onClick, button } = setup();
    fireEvent.keyDown(button, { key: "Enter" });
    vi.advanceTimersByTime(HOLD_TIME / 2);
    fireEvent.keyUp(button, { key: "Enter" });
    vi.advanceTimersByTime(HOLD_TIME);
    expect(onClick).not.toHaveBeenCalled();
  });

  // A screen reader's "activate", switch access or a script: a click with no press behind it.
  it("confirms at once on an activation that is not a press", () => {
    const { onClick, button } = setup();
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
