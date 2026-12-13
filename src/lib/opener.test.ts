import { afterEach, describe, expect, it, vi } from "vitest";

import { recentOpener } from "./opener";

describe("what opened a surface", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("keeps the pressed control, its row and name, and the point pressed", () => {
    document.body.innerHTML = `<table><tbody><tr data-row-id="CUS-1"><td><button aria-label="Edit"><span>icon</span></button></td></tr></tbody></table>`;
    const icon = document.querySelector("span")!;
    icon.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 40, clientY: 60 }));
    expect(recentOpener()).toMatchObject({ node: document.querySelector("button"), rowId: "CUS-1", label: "Edit", x: 40, y: 60 });
  });

  it("keeps the point of a press on no control, and forgets a press that is too old", () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<p>text</p>`;
    document.querySelector("p")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 5, clientY: 7 }));
    expect(recentOpener()).toEqual(expect.objectContaining({ x: 5, y: 7 }));
    expect(recentOpener()?.node).toBeUndefined();
    vi.advanceTimersByTime(2000);
    expect(recentOpener()).toBeNull();
  });
});
