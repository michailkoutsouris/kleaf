import { act, renderHook } from "@testing-library/react";
import { useDialogPane } from "@/components/ui/dialog-keys";
import { preferenceKey } from "@/shared/preferences";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  installKeyboardLayer,
  masterKeyLabel,
  pageShortcutKeys,
  registerSearchField,
  registerSearchOpener,
  setMasterKey,
  tabLettersForMaster,
  useMacroHeld,
  useMasterKey,
  type KeyboardActions,
} from "@/lib/keyboard-macros";

const keydown = (init: KeyboardEventInit, target: EventTarget = window) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
  });
const keyup = (init: KeyboardEventInit) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keyup", init));
  });

let actions: KeyboardActions;
let uninstall = () => {};
const held = () => renderHook(() => useMacroHeld());

describe("the keyboard layer", () => {
  beforeEach(() => {
    window.localStorage.clear();
    actions = {
      pages: () => [],
      navigate: vi.fn(),
      currentPath: () => "/",
      previousPath: () => null,
      openPalette: vi.fn(),
      paletteOpen: () => false,
    };
    uninstall = installKeyboardLayer(actions);
  });
  afterEach(() => uninstall());

  it("jumps to the page whose chip shows the pressed key: D, then 1 to 9 and 0", () => {
    const pages = Array.from({ length: 11 }, (_, index) => `/page-${index + 1}`);
    actions.pages = () => pages;
    const keys = pageShortcutKeys(pages);
    expect(keys.get("/page-1")).toBe("1");
    expect(keys.get("/page-10")).toBe("0");
    expect(keys.has("/page-11")).toBe(false);

    keydown({ code: "Digit0", altKey: true });
    expect(actions.navigate).toHaveBeenLastCalledWith("/page-10");
    keydown({ code: "Numpad2", altKey: true });
    expect(actions.navigate).toHaveBeenLastCalledWith("/page-2");
    keydown({ code: "KeyD", altKey: true });
    expect(actions.navigate).toHaveBeenLastCalledWith([...keys].find(([, key]) => key === "D")?.[0]);
  });

  it("defaults the master key to alt with the full QWERTY tab row", () => {
    const { result } = renderHook(() => useMasterKey());
    expect(result.current).toBe("alt");
    expect(tabLettersForMaster("alt")[0]).toBe("Q");
  });

  it("holds while the master key is down and lets go on release", () => {
    const { result } = held();
    keydown({ key: "Alt", code: "AltLeft", altKey: true });
    expect(result.current).toBe(true);
    keyup({ key: "Alt", code: "AltLeft" });
    expect(result.current).toBe(false);
  });

  it("persists a new master key and shifts the tab letters off Q/W for meta", () => {
    const { result } = held();
    act(() => setMasterKey("meta"));
    expect(window.localStorage.getItem(preferenceKey("masterKey"))).toBe(JSON.stringify("meta"));
    // Cmd+Q quits and Cmd+W closes the tab — those letters must not be mapped.
    expect(tabLettersForMaster("meta")[0]).toBe("E");
    expect(tabLettersForMaster("meta")).not.toContain("W");

    keydown({ key: "Alt", code: "AltLeft", altKey: true });
    expect(result.current).toBe(false);
    keydown({ key: "Meta", code: "MetaLeft", metaKey: true });
    expect(result.current).toBe(true);
  });

  it("does not hold when an extra modifier is down, while typing, or under a dialog", () => {
    const { result } = held();
    keydown({ key: "Alt", code: "AltLeft", altKey: true, ctrlKey: true });
    expect(result.current).toBe(false);

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    keydown({ key: "Alt", code: "AltLeft", altKey: true });
    expect(result.current).toBe(false);
    input.remove();

    // An open dialog pane registers with the dialog keyboard engine, which the layer asks.
    const pane = renderHook(() => useDialogPane(document.createElement("div"), true));
    keydown({ key: "Alt", code: "AltLeft", altKey: true });
    expect(result.current).toBe(false);
    pane.unmount();
  });

  it("keeps holding while the other Alt is still down, and lets go when the window loses focus", () => {
    const { result } = held();
    keydown({ key: "Alt", code: "AltLeft", altKey: true });
    keyup({ key: "Alt", code: "AltRight", altKey: true });
    expect(result.current).toBe(true);

    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(result.current).toBe(false);
  });

  it("opens the palette on Ctrl or Cmd + K, even while typing", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    keydown({ key: "k", metaKey: true }, input);
    expect(actions.openPalette).toHaveBeenCalledTimes(1);
    input.remove();
  });

  it("focuses the registered search on \"/\", else opens the palette", () => {
    keydown({ key: "/" });
    expect(actions.openPalette).toHaveBeenCalledTimes(1);

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.getClientRects = () => [{}] as unknown as DOMRectList;
    const focus = vi.fn();
    const stop = registerSearchField({ element: () => input, focus });
    keydown({ key: "/" });
    expect(focus).toHaveBeenCalledTimes(1);
    expect(actions.openPalette).toHaveBeenCalledTimes(1);
    stop();
    input.remove();
  });

  it("opens the collapsed table search on master + /", () => {
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.getClientRects = () => [{}] as unknown as DOMRectList;
    const open = vi.fn();
    const stop = registerSearchOpener({ element: () => button, open });
    keydown({ key: "/", code: "Slash", altKey: true });
    expect(open).toHaveBeenCalledTimes(1);
    stop();
    button.remove();
  });

  it("names the master key one way per platform", () => {
    expect(masterKeyLabel("alt", "mac")).toEqual({ name: "Option", short: "OPT", prefix: "⌥" });
    expect(masterKeyLabel("alt", "windows").prefix).toBe("Alt+");
    expect(masterKeyLabel("meta", "windows").short).toBe("WIN");
    expect(masterKeyLabel("meta", "linux").prefix).toBe("Super+");
  });
});
