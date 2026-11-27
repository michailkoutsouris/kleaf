# LM Korvin design system

The interface is being rebuilt on one system: white surfaces on a cool canvas,
hairlines in place of shadows, near-black text, and one accent. This file is
the reference the rollout is held to. The tokens are CSS variables in
`src/index.css`; the primitives that use them are in `src/components/ui/`
(`AGENTS.md`, "Shared UI primitives"). Status: **prototype**. The foundation
reaches every screen through the tokens; the gate (setup, unlock, restore),
the customers list and the customer dialog are designed to it, and the other
modules have only inherited it.

## Principles

1. **Quiet by default.** A screen is ink on white. Colour is information:
   the accent marks the one thing to do next, red an error, green a success.
2. **Lines, not boxes of shadow.** A surface at rest is separated by a 1px
   hairline. Only what floats over the page (menus, dialogs) casts a shadow.
3. **Compact, on a 4px grid.** Controls are 32px tall and table rows about
   40px, so a small business sees its records without scrolling. Space goes
   between groups, not inside them.
4. **One voice.** Inter everywhere, a notch heavier than regular and slightly
   tight; JetBrains Mono only for amounts, codes and keys.
5. **Both themes are finished.** Every colour is a token with a light and a
   dark value, and text pairs meet WCAG AA in both (`src/theme-contrast.test.ts`).

## Colour tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--background` | `#f4f5f6` | `#101113` | The canvas: the window behind every page, and the sidebar |
| `--card` | `#ffffff` | `#1c1d1f` | Surfaces: cards, tables, dialogs, the gate's form |
| `--popover` | `#ffffff` | `#232529` | Menus, popovers, tooltips |
| `--secondary` | `#eeeff1` | `#2e3238` | Hover and selected fills, neutral chips, the table header tint |
| `--input` | `#ffffff` | `#17181a` | The fill of a control |
| `--border` | `#e4e7ec` | `#2e3238` | The hairline: card edges, row dividers, separators |
| `--border-strong` | `#d3d8df` | `#3f4550` | A control's edge (`border-input`), outline buttons |
| `--foreground` | `#1c1d1f` | `#eeeff1` | Text and headings |
| `--secondary-foreground` | `#2e3238` | `#eeeff1` | Field labels, text on neutral fills |
| `--muted-foreground` | `#636b79` | `#9aa3b1` | Secondary text, column headers, placeholders, resting icons |
| `--primary` / `--accent` | `#2468e8` | `#538bf3` | The accent: the primary button, links, focus, the active step |
| `--primary-hover` | `#1754cf` | `#6e9ef7` | The primary button under the pointer; text on the accent wash |
| `--primary-foreground` | `#ffffff` | `#101113` | Text on the accent |
| `--accent-soft` | `#e4edff` | `#122649` | The accent wash: selected rows, the accent badge |
| `--destructive` | `#d32222` | `#ed5a5a` | Errors and destructive actions |
| `--success` | `#147b3b` | `#2abb62` | Success figures and badges |
| `--warning` | `#ce7f09` | `#f8ae1b` | Warning fills; warning text is `--warning-foreground` |
| `--overlay` | `#101113` | `#090a0b` | The dim behind a dialog (35% light, 70% dark) |

The reference cobalt is `#266df0`. The light token is two points deeper so
link text keeps 4.5:1 on the canvas and white keeps it on the button. The grey
of secondary text is a step deeper than the reference slate for the same
reason. In the dark theme the accent is lighter and takes dark text.

`--korvin-page-accent-rgb` and the `korvin-page-accent-*` classes are the
older per-module tints. They still work for modules not yet redesigned; a
redesigned page does not set one.

## Type

Inter (variable, with its optical-size axis) for everything; JetBrains Mono
for amounts, codes and keys. Both ship inside the app with Latin, Greek and
Cyrillic. Body text is 14px at weight 450 with -0.01em tracking; emphasis is
500, headings 600. Nothing is tracked wider than 0 except the uppercase
eyebrow.

| Role | Size / line | Weight | Where |
| --- | --- | --- | --- |
| Gate title | 28-40px / 1.1, -0.025em | 600 | The one heading on a gate screen |
| Page title | 22px / 1.25, -0.02em | 600 | `PageHeader` |
| Dialog title | 16px, -0.015em | 600 | `FormDialogShell` |
| Section and card title | 15px, -0.01em | 600 | `SectionHeader`, `CardTitle`, `FieldSection` (13px) |
| Body | 14px / 1.45 | 450 | Paragraphs, inputs |
| Control and label | 13px | 500 | Buttons, field labels, tabs, table cells and headers |
| Caption | 12px | 450-500 | Badges (11.5px), help text, secondary lines |
| Figures | 12.5px mono, tabular | 400-500 | Amounts and codes in tables |

## Space, size and shape

- Spacing steps: 4, 8, 12, 16, 20, 24, 32, 40px. Inside a group 8-12px;
  between groups 16-24px; a card's padding is 16px, a dialog's 20px, the
  gate card's 24px.
- Controls are `--control-h` (32px; 40px on the gate, 44px under 1024px wide).
  Table cells are padded 6px by 12px.
- Radii: 7px badges and chips (`rounded-sm`), 10px buttons, inputs and tabs
  (`rounded-md`), 12px cards and tables (`rounded-lg`), 14px dialogs and the
  gate's frame and card (`rounded-xl`). The "sharp corners" preference sets
  all four to 0.

## Elevation

| Level | Shadow | Use |
| --- | --- | --- |
| Rest | none, or `shadow-xs` (1px, 5%) | Cards, tables, buttons: the hairline does the work |
| Raised | `shadow-md` | A card that must lift off a busy background |
| Floating | `shadow-lg` | Menus, popovers, date pickers |
| Modal | `shadow-xl` | Dialogs, the gate card |

Shadows are tinted blue-grey (`rgb(28 40 64 / …)`) at 4-18% in the light
theme and plain black in the dark one, where the lighter surface carries the
separation.

## States

- **Focus**: a 2px cobalt outline, 2px off the element, on everything; a
  control instead takes a cobalt edge and a soft 3px halo.
- **Hover**: neutral fill (`--secondary`); the primary button darkens.
- **Invalid**: the control's edge turns red (`aria-invalid`) and the reason
  sits under it (`FieldError`), named by `aria-describedby`. A refused save
  is still a destructive toast.
- **Disabled**: 50-60% opacity, no pointer.
- **Empty**: an icon tile, a title, one line and the action, with no frame of
  its own (`EmptyState`).

## The gate

Setup, unlock and restore share one layout (`GateFrame` in
`BusinessFileGate.tsx`): a dark window, the logo in a slim bar, and a
landscape photograph in a 14px-rounded frame. The screen's title sits on the
photograph; everything else is in one card. A shade (an even veil plus a
darker pool behind the title and card) keeps the title readable whatever the
picture does there. The frame is dark in both themes; the card follows the
theme. The photographs are `public/backgrounds/` (valley: setup, lake:
unlock, coast: restore). The entrance fade is skipped under
`prefers-reduced-motion`.

## Do

- Use the tokens and primitives; restyle in the primitive, never per page.
- Keep one primary (cobalt) button per screen or dialog. Everything else is
  outline or ghost.
- Put a dialog's actions at its trailing edge, primary last, and group a long
  form into `FieldSection`s.
- Open a list as a table, with single-line rows, muted headers and quiet row
  actions that take colour on hover.
- Check both themes, and add a pair to `theme-contrast.test.ts` for any new
  text-on-surface combination.

## Don't

- Don't add a second accent, a gradient fill or a decorative tint. Status
  colours are for status.
- Don't use a shadow to separate surfaces at rest, or a border heavier than 1px.
- Don't round a control more than 10px or a card more than 14px.
- Don't set body text at weight 400 or track it wider than 0.
- Don't put running text on a photograph: only the gate's title, over the shade.
- Don't load a font, image or icon from the network: everything ships in the app.
