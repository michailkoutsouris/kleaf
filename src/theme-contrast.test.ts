// The unlock screen's text against its card meets WCAG AA (4.5:1 for body
// text) in the light and the dark theme, read from the colour tokens in
// index.css that every screen shares.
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

const over = (top: Rgb, alpha: number, below: Rgb): Rgb => top.map((c, i) => alpha * c + (1 - alpha) * below[i]) as Rgb;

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

describe.each(Object.entries(themes))("the unlock screen in the %s theme", (_, theme) => {
  const card = colour(theme, "card");
  const primary = colour(theme, "primary");

  it.each([
    ["muted text (the business file's name)", colour(theme, "muted-foreground"), card],
    ["labels", colour(theme, "card-foreground"), card],
    ["a link button (Use the recovery key instead)", primary, card],
    ["an error", colour(theme, "destructive"), card],
    ["the Unlock button", colour(theme, "primary-foreground"), primary],
    ["the Unlock button under the pointer", colour(theme, "primary-foreground"), over(primary, 0.9, card)],
  ])("%s meets WCAG AA contrast", (_, text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });
});
