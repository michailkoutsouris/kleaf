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

/** A token's value with its aliases followed: `H S% L%`, or `H S% L% / A` for a wash. */
function value(theme: Record<string, string>, name: string): string {
  const alias = theme[name].match(/^var\(--([\w-]+)\)$/);
  return alias ? value(theme, alias[1]) : theme[name];
}

function colour(theme: Record<string, string>, name: string): Rgb {
  const [h, s, l] = value(theme, name).split(/\s+/).map((part) => parseFloat(part));
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

/** A wash (a token with its own alpha) as it looks laid over `surface`. */
function over(theme: Record<string, string>, wash: string, surface: Rgb): Rgb {
  const alpha = parseFloat(value(theme, wash).split("/")[1] ?? "1");
  const top = colour(theme, wash);
  return surface.map((channel, i) => top[i] * alpha + channel * (1 - alpha)) as Rgb;
}

function contrast(a: Rgb, b: Rgb): number {
  const luminance = (rgb: Rgb) => {
    const [r, g, bl] = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const light = tokens(".light");
const themes = { light, dark: { ...light, ...tokens(".dark") } };

describe.each(Object.entries(themes))("the %s theme", (name, theme) => {
  const card = colour(theme, "card");
  const canvas = colour(theme, "background");
  const popover = colour(theme, "popover");
  // Accent-coloured text: a deeper green on light surfaces, the accent itself on dark ones.
  const accentInk = colour(theme, "accent-text");
  const primary = colour(theme, "primary");
  const surfaces: [string, Rgb][] = [
    ["the canvas", canvas],
    ["a card", card],
    ["a menu", popover],
  ];

  it.each([
    ["muted text (the business file's name)", colour(theme, "muted-foreground"), card],
    ["labels", colour(theme, "card-foreground"), card],
    ["a heading", colour(theme, "heading-foreground"), card],
    ["field labels", colour(theme, "secondary-foreground"), card],
    // (In the app. On the gate the owner chose the accent itself for links, in both themes: gate.css.)
    ["a link (a supplier's email address)", accentInk, card],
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
    ["muted text on a solid neutral fill", colour(theme, "muted-foreground"), colour(theme, "secondary")],
    ["a menu's text", colour(theme, "popover-foreground"), popover],
    ["a menu's muted text", colour(theme, "muted-foreground"), popover],
  ])("%s meets WCAG AA contrast", (_, text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  // The state washes sit on every surface: text keeps AA on each of them.
  it.each(surfaces.flatMap(([name, surface]) => ["fill-hover", "fill-selected", "fill-sunken"].map((wash) => [wash, name, surface] as const)))(
    "text and muted text keep AA on %s over %s",
    (wash, _, surface) => {
      const fill = over(theme, wash, surface);
      expect(contrast(colour(theme, "foreground"), fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colour(theme, "muted-foreground"), fill)).toBeGreaterThanOrEqual(4.5);
    },
  );

  // The chosen segment of a segmented control: a chip on the sunken track,
  // its label in the heading colour; the others stay muted on the track.
  it.each(surfaces)("a segmented control's labels keep AA on %s", (_, surface) => {
    const track = over(theme, "fill-sunken", surface);
    const chip = over(theme, "segment-selected", track);
    expect(contrast(colour(theme, "heading-foreground"), chip)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colour(theme, "muted-foreground"), track)).toBeGreaterThanOrEqual(4.5);
  });

  // A checkbox, radio or switch that is on: its mark stands out from its fill.
  it("the mark of an on control stands out from its fill", () => {
    expect(contrast(colour(theme, "control-on-foreground"), colour(theme, "control-on"))).toBeGreaterThanOrEqual(3);
  });

  // WCAG 1.4.11: what marks a control or its state is 3:1 against what it sits on.
  it.each(surfaces)("a small control's edge stands out on %s", (_, surface) => {
    expect(contrast(colour(theme, "control-edge"), surface)).toBeGreaterThanOrEqual(3);
  });

  // The owner chose the accent itself for the focus ring and for "on" in both themes. On dark
  // surfaces that is well past 3:1; on light ones it is about 1.6:1, knowingly, so only dark is held to it.
  it.runIf(name === "dark").each(surfaces)("the focus ring and an on control stand out on %s", (_, surface) => {
    expect(contrast(colour(theme, "ring"), surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(colour(theme, "control-on"), surface)).toBeGreaterThanOrEqual(3);
  });
});
