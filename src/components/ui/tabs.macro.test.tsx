import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { KeyboardMacroProvider } from "@/context/KeyboardMacroContext";
import { MASTER_KEY_STORAGE_KEY } from "@/lib/keyboard-macros";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const holdMaster = (init: KeyboardEventInit) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", init));
  });
const releaseMaster = (init: KeyboardEventInit) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keyup", init));
  });

const renderTabs = (macroKeys = true) =>
  render(
    <KeyboardMacroProvider>
      <Tabs defaultValue="a">
        <TabsList macroKeys={macroKeys || undefined}>
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
        <TabsContent value="a">A</TabsContent>
        <TabsContent value="b">B</TabsContent>
      </Tabs>
    </KeyboardMacroProvider>,
  );

describe("TabsList keyboard macro", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("labels opted-in page tabs with QWERTY letters while Alt is held", () => {
    renderTabs();

    const list = screen.getByRole("tablist");
    expect(list).toHaveAttribute("data-macro-tabs", "");
    expect(list).not.toHaveAttribute("data-macro-active");

    holdMaster({ key: "Alt", code: "AltLeft", altKey: true });

    expect(list).toHaveAttribute("data-macro-active", "");
    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]).toHaveAttribute("data-macro-key", "Q");
    expect(tabs[1]).toHaveAttribute("data-macro-key", "W");

    releaseMaster({ key: "Alt", code: "AltLeft" });
    expect(tabs[0]).not.toHaveAttribute("data-macro-key");
    expect(list).not.toHaveAttribute("data-macro-active");
  });

  it("starts the letters at E for a Cmd master (Q/W are browser-reserved)", () => {
    window.localStorage.setItem(MASTER_KEY_STORAGE_KEY, "meta");
    renderTabs();

    holdMaster({ key: "Meta", code: "MetaLeft", metaKey: true });

    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]).toHaveAttribute("data-macro-key", "E");
    expect(tabs[1]).toHaveAttribute("data-macro-key", "R");
  });

  it("leaves tab bars without the macroKeys opt-in untouched", () => {
    renderTabs(false);

    holdMaster({ key: "Alt", code: "AltLeft", altKey: true });

    expect(screen.getByRole("tablist")).not.toHaveAttribute("data-macro-tabs");
    expect(screen.getAllByRole("tab")[0]).not.toHaveAttribute("data-macro-key");
  });
});
