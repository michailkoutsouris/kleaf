import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import {
  KeyboardMacroProvider,
  useKeyboardMacro,
} from "@/context/KeyboardMacroContext";
import { MASTER_KEY_STORAGE_KEY } from "@/lib/keyboard-macros";

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <KeyboardMacroProvider>{children}</KeyboardMacroProvider>
);

const keydown = (init: KeyboardEventInit) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", init));
  });
const keyup = (init: KeyboardEventInit) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keyup", init));
  });

describe("KeyboardMacroContext", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("defaults the master key to alt with the full QWERTY tab row", () => {
    const { result } = renderHook(() => useKeyboardMacro(), { wrapper });
    expect(result.current.masterKey).toBe("alt");
    expect(result.current.macroActive).toBe(false);
    expect(result.current.tabLetters[0]).toBe("Q");
  });

  it("activates while the master key is held and clears on release", () => {
    const { result } = renderHook(() => useKeyboardMacro(), { wrapper });

    keydown({ key: "Alt", code: "AltLeft", altKey: true });
    expect(result.current.macroActive).toBe(true);

    keyup({ key: "Alt", code: "AltLeft" });
    expect(result.current.macroActive).toBe(false);
  });

  it("persists a new master key and shifts the tab letters off Q/W for meta", () => {
    const { result } = renderHook(() => useKeyboardMacro(), { wrapper });

    act(() => result.current.setMasterKey("meta"));
    expect(result.current.masterKey).toBe("meta");
    expect(window.localStorage.getItem(MASTER_KEY_STORAGE_KEY)).toBe("meta");
    // Cmd+Q quits and Cmd+W closes the tab — those letters must not be mapped.
    expect(result.current.tabLetters[0]).toBe("E");
    expect(result.current.tabLetters).not.toContain("Q");
    expect(result.current.tabLetters).not.toContain("W");

    // Alt no longer reveals the overlay…
    keydown({ key: "Alt", code: "AltLeft", altKey: true });
    expect(result.current.macroActive).toBe(false);

    // …but the newly-chosen Meta does.
    keydown({ key: "Meta", code: "MetaLeft", metaKey: true });
    expect(result.current.macroActive).toBe(true);
  });

  it("does not reveal when an extra modifier is held alongside the master key", () => {
    const { result } = renderHook(() => useKeyboardMacro(), { wrapper });
    keydown({ key: "Alt", code: "AltLeft", altKey: true, ctrlKey: true });
    expect(result.current.macroActive).toBe(false);
  });

  it("does not reveal while focus is in a text field", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    const { result } = renderHook(() => useKeyboardMacro(), { wrapper });
    keydown({ key: "Alt", code: "AltLeft", altKey: true });
    expect(result.current.macroActive).toBe(false);

    input.remove();
  });

  it("does not reveal while a modal dialog is open", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    document.body.appendChild(dialog);

    const { result } = renderHook(() => useKeyboardMacro(), { wrapper });
    keydown({ key: "Alt", code: "AltLeft", altKey: true });
    expect(result.current.macroActive).toBe(false);

    dialog.remove();
  });

  it("keeps the overlay while a second same-name modifier is still held", () => {
    const { result } = renderHook(() => useKeyboardMacro(), { wrapper });

    keydown({ key: "Alt", code: "AltLeft", altKey: true });
    expect(result.current.macroActive).toBe(true);

    // Release one Alt while the other is still down (event.altKey stays true).
    keyup({ key: "Alt", code: "AltRight", altKey: true });
    expect(result.current.macroActive).toBe(true);

    // Full release.
    keyup({ key: "Alt", code: "AltLeft", altKey: false });
    expect(result.current.macroActive).toBe(false);
  });

  it("clears a stuck overlay when the window loses focus", () => {
    const { result } = renderHook(() => useKeyboardMacro(), { wrapper });

    keydown({ key: "Alt", code: "AltLeft", altKey: true });
    expect(result.current.macroActive).toBe(true);

    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(result.current.macroActive).toBe(false);
  });
});
