import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { installKeyboardLayer } from "@/lib/keyboard-macros";

const press = (init: KeyboardEventInit) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", init));
  });
const renderTabs = (macroKeys: boolean, onValueChange?: (value: string) => void) =>
  render(
    <Tabs defaultValue="a" onValueChange={onValueChange}>
      <TabsList macroKeys={macroKeys || undefined}>
        <TabsTrigger value="a">Alpha</TabsTrigger>
        <TabsTrigger value="b">Beta</TabsTrigger>
        <TabsTrigger value="c" disabled>Gamma</TabsTrigger>
      </TabsList>
      <TabsContent value="a">A</TabsContent>
      <TabsContent value="b">B</TabsContent>
      <TabsContent value="c">C</TabsContent>
    </Tabs>,
  );

let uninstall = () => {};

describe("TabsList keyboard macro", () => {
  beforeEach(() => {
    window.localStorage.clear();
    uninstall = installKeyboardLayer({
      pages: () => [],
      navigate: () => {},
      currentPath: () => "/",
      previousPath: () => null,
      openPalette: () => {},
      paletteOpen: () => false,
    });
  });
  afterEach(() => uninstall());

  it("picks a page tab on master + its letter, as a click would, and skips a disabled one", () => {
    const picked: string[] = [];
    renderTabs(true, (value) => picked.push(value));

    press({ key: "w", code: "KeyW", altKey: true });
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute("data-state", "active");
    expect(picked).toEqual(["b"]);

    press({ key: "e", code: "KeyE", altKey: true });
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute("data-state", "active");
  });

  it("leaves tab bars without the macroKeys opt-in alone", () => {
    renderTabs(false);
    press({ key: "w", code: "KeyW", altKey: true });
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute("data-state", "active");
  });
});
