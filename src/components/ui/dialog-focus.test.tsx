import { afterEach, describe, expect, it } from "vitest";

import {
  isInteractionInFloatingLayer,
  restoreDialogFocus,
} from "@/components/ui/dialog";

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

describe("restoreDialogFocus", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("pulls focus back into the pane when it was lost to an outside element", async () => {
    document.body.innerHTML = `
      <button id="outside">outside</button>
      <div id="pane" tabindex="-1"><input id="field" /></div>
    `;
    const outside = document.getElementById("outside") as HTMLButtonElement;
    const pane = document.getElementById("pane") as HTMLDivElement;
    outside.focus();
    expect(document.activeElement).toBe(outside);

    restoreDialogFocus(pane);
    await nextFrame();

    expect(document.activeElement).toBe(pane);
  });

  it("leaves focus alone when it is already inside the pane", async () => {
    document.body.innerHTML = `<div id="pane" tabindex="-1"><input id="field" /></div>`;
    const field = document.getElementById("field") as HTMLInputElement;
    field.focus();
    expect(document.activeElement).toBe(field);

    restoreDialogFocus(document.getElementById("pane") as HTMLDivElement);
    await nextFrame();

    // Focus stays on the inner field — not stolen up to the container.
    expect(document.activeElement).toBe(field);
  });

  it("restores focus when called BEFORE the browser blurs (pointerdown ordering)", async () => {
    // Radix fires onInteractOutside on pointerdown, while focus is still
    // inside the pane; the browser blurs to <body> on mousedown afterwards.
    // The restore decision must therefore happen at rAF time, not call time.
    document.body.innerHTML = `<div id="pane" tabindex="-1"><input id="field" /></div>`;
    const pane = document.getElementById("pane") as HTMLDivElement;
    const field = document.getElementById("field") as HTMLInputElement;
    field.focus();
    expect(document.activeElement).toBe(field);

    restoreDialogFocus(pane); // called while focus is still inside
    field.blur(); // the browser's mousedown default: focus falls to <body>
    expect(document.activeElement).toBe(document.body);

    await nextFrame();
    expect(document.activeElement).toBe(pane);
  });

  it("does nothing for a null target", async () => {
    document.body.innerHTML = `<button id="x">x</button>`;
    const x = document.getElementById("x") as HTMLButtonElement;
    x.focus();

    restoreDialogFocus(null);
    await nextFrame();

    expect(document.activeElement).toBe(x);
  });
});

describe("isInteractionInFloatingLayer", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("recognizes targets inside a portalled Radix popper", () => {
    // Every Radix popper (Popover, Select, date-picker calendar…) mounts
    // inside this wrapper at document.body — DOM-outside the dialog while
    // logically inside it.
    document.body.innerHTML = `
      <div data-radix-popper-content-wrapper>
        <div role="grid"><button id="day">10</button></div>
      </div>
      <button id="plain">outside</button>
    `;
    expect(
      isInteractionInFloatingLayer(document.getElementById("day")),
    ).toBe(true);
    expect(
      isInteractionInFloatingLayer(document.getElementById("plain")),
    ).toBe(false);
  });

  it("is false for null and non-element targets", () => {
    expect(isInteractionInFloatingLayer(null)).toBe(false);
    expect(isInteractionInFloatingLayer(document)).toBe(false);
    expect(isInteractionInFloatingLayer(window)).toBe(false);
  });
});
