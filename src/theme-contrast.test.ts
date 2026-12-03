// Text against the surfaces it sits on meets WCAG AA (4.5:1 for body text) in
// the light and the dark theme, read from the colour tokens in index.css that
// every screen shares (DESIGN.md lists them).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/index.css", "utf8");

/** The `--name: H S% L%` tokens of the first `selector {` block inside `@layer base`. */
function tokens(selector: string): Record<string, string> {
  const base = css.slice(css.indexOf("@layer base {"));
  const start = base.indexOf(`${selector} {`);
  const block = base.slice(start, base.indexOf("\n  }", start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

type Rgb = [number, number, number];

function colour(theme: Record<string, string>, name: string): Rgb {
  const value = theme[name];
  const alias = value.match(/^var\(--([\w-]+)\)$/);
  if (alias) return colour(theme, alias[1]);
  const [h, s, l] = value.split(/\s+/).map((part) => parseFloat(part));
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

function contrast(a: Rgb, b: Rgb): number {
  const luminance = (rgb: Rgb) => {
    const [r, g, bl] = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const light = tokens(":root");
const themes = { light, dark: { ...light, ...tokens(".dark") } };

describe.each(Object.entries(themes))("text in the %s theme", (_, theme) => {
  const card = colour(theme, "card");
  const canvas = colour(theme, "background");
  const accentInk = colour(theme, "accent-ink");
  const primary = colour(theme, "primary");

  it.each([
    ["muted text (the business file's name)", colour(theme, "muted-foreground"), card],
    ["labels", colour(theme, "card-foreground"), card],
    ["field labels", colour(theme, "secondary-foreground"), card],
    ["a link button (Use the recovery key instead)", accentInk, card],
    ["an error", colour(theme, "destructive"), card],
    ["the Unlock button", colour(theme, "primary-foreground"), primary],
    ["the Unlock button under the pointer", colour(theme, "primary-foreground"), colour(theme, "primary-hover")],
    ["a destructive button", colour(theme, "destructive-foreground"), colour(theme, "destructive")],
    ["an accent badge", accentInk, colour(theme, "accent-soft")],
    ["text on the canvas", colour(theme, "foreground"), canvas],
    ["muted text on the canvas", colour(theme, "muted-foreground"), canvas],
    ["a link on the canvas", accentInk, canvas],
    ["an error on the canvas", colour(theme, "destructive"), canvas],
    ["a success figure on the canvas", colour(theme, "success"), canvas],
    ["muted text on a hovered row", colour(theme, "muted-foreground"), colour(theme, "secondary")],
    ["a menu's text", colour(theme, "popover-foreground"), colour(theme, "popover")],
    ["a menu's muted text", colour(theme, "muted-foreground"), colour(theme, "popover")],
  ])("%s meets WCAG AA contrast", (_, text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  // Non-text contrast (WCAG 1.4.11): what marks the selected segment.
  it("the segmented control's selected edge stands out from its track", () => {
    expect(contrast(colour(theme, "muted-foreground"), colour(theme, "secondary"))).toBeGreaterThanOrEqual(3);
  });
});
