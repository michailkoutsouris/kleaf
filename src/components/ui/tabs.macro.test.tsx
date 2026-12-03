import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { KeyboardMacroProvider } from "@/context/KeyboardMacroContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const holdMaster = (init: KeyboardEventInit) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", init));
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

  it("opts page tabs into shortcuts without adding badges while Alt is held", () => {
    renderTabs();
    holdMaster({ key: "Alt", code: "AltLeft", altKey: true });

    const list = screen.getByRole("tablist");
    expect(list).toHaveAttribute("data-macro-tabs", "");
    expect(list).not.toHaveAttribute("data-macro-active");
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).not.toHaveAttribute("data-macro-key");
    }
  });

  it("leaves tab bars without the macroKeys opt-in untouched", () => {
    renderTabs(false);

    holdMaster({ key: "Alt", code: "AltLeft", altKey: true });

    expect(screen.getByRole("tablist")).not.toHaveAttribute("data-macro-tabs");
    expect(screen.getAllByRole("tab")[0]).not.toHaveAttribute("data-macro-key");
  });
});
