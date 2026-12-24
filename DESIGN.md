# kleaf design system

One system for the whole app, "midnight": layered surfaces in cool greys
(near-black in the dark theme, its light counterpart in the light one),
hairlines in place of shadows, quiet regular-weight text, and one shamrock
green accent kept for the primary action, what is checked or on, and small
accent text. The only other colours are the status colours. This file is what the
rollout is held to. The tokens are CSS variables in `src/index.css`; the
primitives that use them are in `src/components/ui/` (`AGENTS.md`, "Shared UI
primitives").

Status: **shipped.** The shell (sidebar, page panel, frameless window), the
gate, the motion system, the states of every shared primitive and every
module are on the recipes below. Customers (list, dialog, detail page) is the
reference implementation. New screens follow the checklists literally.

## Principles

1. **Quiet by default.** A screen is quiet text on a quiet surface. Colour is information:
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
6. **One accent, no module colours.** Cobalt is the only accent. A module has
   no colour of its own: its icon is neutral grey, its page has no tint and
   its dialogs no tinted badge. Success, warning, danger and info colours
   mean a status and nothing else.

### How the brief is applied

**Motion** is used where it explains something and nowhere else.

- *Easing, snappy timing*: four durations and four easings (tokens below).
  Arrivals ease out, departures ease in and are faster than arrivals, so
  nothing lingers. Nothing runs longer than 320ms.
- *Spatial continuity, arcs, staging*: a popover, menu, select or tooltip
  grows out of the control that opened it (`.kleaf-pop`); a dialog arrives
  from the direction of what opened it and settles in the centre
  (`.kleaf-dialog-pop` with `lib/opened-from.ts`); a page rises 6px into
  place in a panel whose head never moves; scrolled, the head's band slides
  away and its title shrinks into the pinned strip.
- *Squash and stretch, exaggerated feedback*: a button gives under the
  pointer (scale 0.97 within 90ms). A row just added to a table is washed
  with the accent for a moment so the eye finds it (`.kleaf-row-in`).
- *Anticipation, follow through*: a row being deleted steps back at once and
  leaves when the business file confirms (`pendingRowIds`); a dialog lands
  on the spring with a slight overshoot and, closing, swells a hair before it
  shrinks away; the add mark lands with the same spring (`--ease-spring`).
- *Secondary action*: icons stay still under the pointer. The one exception
  is the add mark of a page's primary (green) button, which turns a quarter
  while it is hovered (`.kleaf-animated-plus`). That is the only decorative motion.
- *Pose to pose*: states are distinct poses (rest, hover, pressed, focused,
  selected, disabled, loading); only the change between two is animated.
- *Purposeful*: no motion loops, none delays input (what leaves stops taking
  the pointer at once), and all of it stops under `prefers-reduced-motion`,
  except that modal surfaces still cross-fade so it stays clear where a
  dialog went.

**UX psychology.**

- *Fitts*: the primary action is always the last button at the top-right of
  the page or the bottom-right of a dialog, with a 40px hit area; row actions
  sit at the row's end, always visible; every target is at least 32px.
- *Hick, Miller, Pareto*: the sidebar's eighteen modules are in seven groups
  of one to six; a group folds away what a business does not use. A table
  shows three row actions at most; the rest go in an actions dialog. A page
  has one primary action.
- *Jakob, consistency, predictability*: sidebar left, title top-left,
  actions top-right, search in the top bar (Ctrl/Cmd+K), Esc cancels, Enter confirms. The
  window buttons are where each OS puts them.
- *Frequency of use, serial position*: groups and items are ordered by how
  often they are reached (selling first, setup-like records last); Settings
  and Lock are anchored at the bottom.
- *Gestalt*: fields are grouped into titled sections divided by hairlines;
  space separates groups and proximity ties a label to its control.
- *Von Restorff*: one green button per screen. A badge takes the accent only
  for the one status that matters in a list.
- *Doherty threshold*: every interaction answers within 100ms: hover and
  press are immediate, a page shows its skeleton before its data, a deleted
  row dims before the save returns.
- *Zeigarnik, goal gradient*: a multi-step flow shows "Step 2 of 4" over a bar
  per step that fills as it goes (`StepProgress`).
- *Postel*: forms accept what people type (a phone without its country code,
  a tax ID with spaces) and normalise it; a suspicious value warns under the
  field and still saves (`FieldWarning`).
- *Tesler*: complexity stays in the app: defaults are pre-selected (the
  default location, the business country), and a dialog opens on the fields
  that matter with the rest below.
- *Occam, aesthetic-usability*: no decoration that is not information; no
  watermark icons, pictures, gradients or tinted panels in a page.
- *Peak-end*: a flow ends on a clear state: the dialog closes, the row
  appears highlighted and a toast names what was saved.

**Visual design.** Hierarchy comes from weight and size on a short scale (the
type table), depth from three elevation levels, rhythm from the 4px grid,
alignment from one content column per page. Every value is a token.

**Usability.**

- *Progressive disclosure*: a list is a table (never cards) with the columns
  that matter; more columns and filters are one click away. A long
  form is one scrolling page of sections, never tabs that hide fields.
- *Recognition over recall*: every icon-only button has a name and a tooltip;
  a shortcut is announced (`aria-keyshortcuts`) and, where a dialog's footer shows one, drawn as a `kbd`.
- *Error prevention and contextual feedback*: a wrong field says so under
  itself; a destructive action is separated from the rest and confirmed; a
  refused save is a toast with the reason.
- *User control*: Cancel is always there; when a dialog closes, focus goes
  back to the button that opened it (`ui/return-focus.ts`, built into
  `DialogContent` and the sidecar host, so every `FormDialogShell` and
  `ConfirmDialog` has it), or to the control that button names in
  `data-return-focus` when saving took it off the page; a dialog with a
  half-filled form does not close on a stray click; the sidebar, its groups,
  the theme and the corners are the person's choice and are remembered on
  this computer.

**Technical UX.** WCAG AA contrast in both themes; one focus ring; full
keyboard reach (skip link, arrow keys in the sidebar, Tab order follows the
page); the layout holds from a 1024px to a 1920px window; reduced motion is
honoured; loading is a skeleton of the real layout; every primitive has every
state.

## Colour tokens

The values live in `src/index.css` (`:root` for light, `.dark` for dark);
`src/theme-contrast.test.ts` holds every text pair to WCAG AA and every
control edge and the ring to 3:1, in both themes. Hue-saturation-lightness
triples; the neutrals are cool greys (hue 210-223), the same family in both
themes.

| Token | Use |
| --- | --- |
| `--background` | The canvas: the window, the sidebar and top bar on it, the band around the page panel |
| `--card` | Surfaces at rest: the page panel, cards, tables, dialogs, the notification center |
| `--popover` | What floats: menus, popovers, select lists, the segmented control's chip in light |
| `--secondary` (`--secondary-hover`) | The one solid neutral fill: a secondary button (one step stronger under the pointer), a switch track, avatars |
| `--fill-hover` / `--fill-selected` / `--fill-sunken` | The state washes, translucent so they sit on any surface (`bg-fill-hover` …; they carry their own alpha, never add `/NN`): under the pointer; pressed, selected, on or open; a sunken well (a segmented control's track, a read-only field, an inset band) |
| `--heading-foreground` | Headings and what is current (`text-heading`); paper white in dark |
| `--foreground` | Body text |
| `--secondary-foreground` | Field labels, text on the solid neutral fill |
| `--muted-foreground` | Secondary text, column headers, resting nav items |
| `--subtle-foreground` | Quieter still: placeholders, disabled text (`text-subtle`) |
| `--border` | The hairline: card and table edges, row dividers, separators |
| `--border-strong` | The strong hairline: menus, dialogs, outline buttons, the segmented chip |
| `--control-edge` | An unchecked switch's track, and a checkbox's or radio's edge under the pointer (`border-control-edge`): 3:1 on card, popover and canvas |
| `--control-on` / `--control-on-foreground` | A checkbox, radio or switch that is on, and its mark: the accent with a dark mark, in both themes (the owner's choice; on light surfaces the accent is below 3:1) |
| `--accent-text` | Accent-coloured TEXT (a link, today's date, an accent badge's label): a deeper green on light surfaces, the accent on dark. On the gate (setup, unlock) it is the accent in both themes too, by the owner's choice. Everything else accent-coloured (icons, the focus ring, fills) is the accent itself in both themes |
| `--success-solid` / `--warning-solid` | A status as a fill (a bar, a dot, a meter, a solid badge): the same bright colour in both themes; `--success` and `--warning` are for text |
| `--field-edge` / `--field-edge-hover` | A text field's or trigger's edge (`border-input`): quiet at rest (`--border-strong`, by the owner's choice; the fill, label and placeholder mark the field), `--control-edge` under the pointer, the ring colour when focused |
| `--input` | The fill of a field |
| `--accent` = `--primary` | Shamrock green: the primary button, a checked box, an on switch, the active step |
| `--primary-hover` | The primary button under the pointer |
| `--primary-foreground` | Dark text on the green |
| `--accent-ink` | Small accent text and links; the focus ring in light (the bright green is 1.6:1 on white); the same as `--accent` in dark |
| `--accent-soft` | The accent wash: a selected row, the accent badge, a row just added |
| `--ring` | The focus outline: `--accent-ink` in light, the accent in dark |
| `--destructive`, `--success`, `--warning` (+ `--warning-foreground`, the warning text colour) | Status only |
| `--tone-tint` | How strongly a status tints a chip or a notice (`.kleaf-tone-*`) |
| `--segment-selected` | The chosen segment's chip: the card in light, the selected wash in dark |
| `--control-thumb` | A switch's knob, in both themes |
| `--overlay` | The dim behind a dialog |
| `--toast-*` | A toast: the card's fill, text and edge, status colours from the theme, accent-ink actions |

Status colour has one vocabulary, `Tone` (`ui/tone.ts`: `neutral`, `info`
(the accent), `success`, `warning`, `danger`), used by badges, alerts,
action menus, metric tiles, charts and status dots. A tint for a chip, an
icon tile or a notice is a `.kleaf-tone-*` class (`TONE_TINT`), coloured
text `TONE_TEXT`, a dot or a bar `TONE_FILL`. Tailwind palette colours (`emerald-500`, `amber-600` and
the like) are not used anywhere; a vehicle's paint swatch and the colours
people give their own data (`ColorDot`, `ColorInput`) are the exceptions,
because there the colour is the data. Printed documents and PDFs
(`DocumentSheet`, `DocumentPdf`, `ReportPdf`) take their colours from one
palette, `PAPER` (`components/documents/paper.ts`): paper stays white in
dark mode and react-pdf cannot read CSS variables, so it restates the light
accent, and `paper.test.ts` keeps it equal to `--accent`.

## Type

Inter (variable, with its optical-size axis) for everything; JetBrains Mono
for amounts, codes and keys. Both ship inside the app with Latin, Greek and
Cyrillic. Three weights and no more: regular 400 (`font-normal`) for text and
quiet controls, medium 510 (`font-medium`) for headings, the primary action
and what is current, semibold 590 (`font-semibold`, and `font-bold` maps to
it) for the rare emphasis (today in a calendar). Tracking is a token:
`tracking-body`, `tracking-heading`, `tracking-display` (large titles and
figures), `tracking-mono`; only the uppercase eyebrow is tracked wider.
Headings (`h1`-`h6`) default to medium in `--heading-foreground`.

| Role | Size / line | Weight | Where |
| --- | --- | --- | --- |
| Page title | 28px / 36px, display tracking | medium | The page head's h1; drawn at 15px once the head has pinned |
| Detail heading | 22px / 1.25 | medium | A detail page's record name (`PageHeader` with breadcrumbs) |
| Dialog title | 16px | medium | `FormDialogShell`, `ConfirmDialog` |
| Section and card title | 15px | medium | `SectionHeader`, `CardTitle`; `FieldSection` is 13px |
| Body | 14px / 1.45 | regular | Paragraphs, inputs |
| Control | 13px / 20px (`text-control`) | regular; medium on the primary button and what is current | Buttons, tabs, table cells and headers, nav items, option rows in a command list |
| Caption | 12px | regular-medium | Badges, help text, sidebar group headings, tooltips |
| Figures | 12.5px mono, tabular | regular-medium | Amounts and codes in tables |

## Space, size and shape

- Spacing steps: 4, 8, 12, 16, 20, 24, 32, 40px. Inside a group 8-12px;
  between groups 16-24px; a card's padding is 16px, a dialog's 20px, the
  gate card's 24px; a page's sections are `--section-gap` (16px) apart.
- Controls are `--control-h` (32px; 40px on the gate).
  Table cells are padded 6px by 12px. Sidebar links are 30px a pixel apart.
- **Hit areas**: 32px at least for any control (a 28px icon button and a
  16px checkbox reach it through an invisible `::before`); 40px for the
  primary action.
- Radii: 4px badges, chips and option rows (`rounded-sm`), 6px every
  control (`rounded-md`), 8px menus, popovers and select lists
  (`--radius-popup`, in `.kleaf-popup`), 12px cards, tables, panels and
  dialogs (`rounded-lg` = `rounded-xl`; nothing is larger). Pills are
  `rounded-full`. The "sharp corners" preference sets them all to 0.
- Edges: a surface's edge is a hairline (`border-hairline`: 1px, 0.5px on a
  2x screen); a control's edge stays a full pixel.

### Layout

| Token | Value | Use |
| --- | --- | --- |
| `--titlebar-h` | 48px | The shell's top bar, the gate's logo bar, the window buttons |
| `--sidebar-w` | 240px | The sidebar, open |
| `--panel-inset` | 8px | The canvas around the page panel (right, bottom, and left when the sidebar is hidden); the top bar is above it |
| `--notifications-w` | 352px | The notification center, open |
| `--notifications-room` | 0, or 360px while the center is open | What the center takes from the window's right edge: the page panel gives it up from a 1360px window, and toasts always move left of it |
| `--page-head-h` | 64px | The page head at rest: a 16px band, then the title row |
| `--page-strip-h` | 48px | The title row, and the strip it pins as when the page scrolls |
| `--shell-chrome-h` | top bar + inset + head | What a frame sized to the window (the calendar) leaves for the shell |
| `--content-max` | 1600px | The content column: a page and the head's title and actions, centred in the panel |
| `--content-narrow` | 896px | A settings or step-by-step page (`width="narrow"`), on the column's left edge |
| `--layout-pad` | 12-24px | The page's side padding, by window width |

The window is at least 1024 by 680 (`desktop/main.ts`): with the sidebar
open that leaves the page a 734px column, four tiles across, and it fits a
1366 by 768 screen's work area. The sidebar is open or hidden, as the person
chose, at any width; there is no narrow layout. So `xl:` (1280px) is the
one breakpoint (`screens` in `tailwind.config.ts`): write the layout that
applies at 1024px unprefixed. Tailwind generates no `sm:`, `md:`, `lg:` or
`2xl:` classes, and ESLint fails the first three.
Content is fluid: metric tiles go 1, 2 then 4 across by the content's own
width (container queries, `kleaf-metric-grid`; a row of two or three
tiles shares the width), a table scrolls sideways
inside its frame with its actions pinned, and the head's title truncates
before its actions do.

### Page width

A page keeps to one centered content column, at most `--content-max`
(1600px) wide. The page header, toolbars, tables, calendars, boards and
charts share this limit. Tables and boards scroll inside their own frames.
`width="narrow"` gives short, text-focused pages a 1024px column aligned
to the start of the content.

| Page | Main surface | Supporting content |
| --- | --- | --- |
| Dashboard | nothing | everything: no single component needs more than the column |
| Sales | the sales ledger table (ten columns, notes) | tiles, tabs, toolbar; Receivables, Tax summary and Profit (seven short columns or fewer) |
| Invoicing, Quotes | nothing | the seven-column tables fit the column |
| Customers | nothing | the table fits the column |
| CRM | the board (five stage columns) | tiles, search and filters |
| Register closure | nothing | the table is short numeric columns that fit |
| Products & Services | nothing | the tables fit the column |
| Inventory | the items table (nine columns) and the stock movements table | tiles, tabs, toolbars; Categories and Counts due (a few columns) |
| Suppliers & Orders | the purchase orders and expenses tables (eight columns, rows that expand) | tiles, tabs, toolbars; the supplier directory (fits) |
| Calendar | the calendar frame, with its own date bar and view switch | search and calendar filters |
| Appointments | the schedule (a column per staff member or day) and its list view | tiles, tabs, the date bar, the staff chips; topics and schedule settings |
| Vehicles | the fleet, repair orders, appointments, rentals, sales listings and check-in tables (seven to nine columns) | tiles, tabs, section headers, toolbars |
| Accommodation | the bookings table (nine columns, scrolls sideways in the column) | tiles, toolbar |
| Reports | the chart card (bar, line, area, pie or table) | saved reports, the builder controls, the summary tiles |
| History | nothing | each entry is one line; wider would only push Reverse away from its entry |
| Working personnel, Locations | nothing | the tables fit the column |
| Settings | nothing | the narrow column |
| A customer's, supplier's or vehicle's page | nothing | a record's tables are short and sit with its facts |

## Elevation

| Level | Shadow | Use |
| --- | --- | --- |
| Rest | none (`shadow-xs` = `--shadow-rest`) | Cards, tables, panels, buttons, the current nav item: only the hairline |
| Action | `shadow-action` (a stacked contact shadow) | The primary button, the one control with a body |
| Raised | `shadow-sm` / `shadow-md` | The segmented control's chip; the tooltip |
| Floating | `shadow-lg` | Menus, popovers, date pickers (`.kleaf-popup`) |
| Modal | `shadow-xl` | Dialogs (`.kleaf-dialog-surface`) |

## Motion

| Token | Value | Use |
| --- | --- | --- |
| `--dur-instant` | 90ms | Press feedback; a floating layer leaving |
| `--dur-fast` | 150ms | Hover, a small state change, a popover arriving, a dialog leaving |
| `--dur-med` | 220ms | A dialog, an overlay or a page arriving |
| `--dur-slow` | 320ms | The sidebar hiding and showing |
| `--ease-out` (`--ease`) | `cubic-bezier(0.16, 1, 0.3, 1)` | What arrives |
| `--ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | What leaves |
| `--ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | What moves (the sidebar) |
| `--ease-spring` | `cubic-bezier(0.34, 1.4, 0.64, 1)` | The overshoot: a dialog landing, the add mark |

Tailwind has them as `duration-instant|fast|med|slow` and
`ease-kleaf|kleaf-in|kleaf-in-out|kleaf-spring`.

The named transitions. Each is built into the primitive, so a module gets it
without asking:

| Transition | Class | Built into | What it does |
| --- | --- | --- | --- |
| Page | `.kleaf-page-in` | `ServicePageShell` | Fades in and rises 6px, 220ms |
| Head pinning | `.kleaf-page-head[data-stuck]` | `Layout` | Once the band has scrolled away, the strip's frosted fill and hairline fade in and the title scales to 15px, 150ms |
| Popover, menu, select | `.kleaf-pop` | `PopoverContent`, `DropdownMenuContent`, `SelectContent` | Scales from 0.96 out of its trigger (Radix's transform origin), 150ms in, 90ms out |
| Dialog | `.kleaf-dialog-pop` | `DialogContent`, the sidecar host (`.kleaf-dialog-flow`) | Opening: fades in over 150ms (ease-out) while it travels from up to 36px toward what opened it (`lib/opened-from.ts`, else 8px below) and scales from 0.95 on the spring over 220ms, landing with a slight overshoot. Closing, 150ms ease-in: swells to 1.008 in the first 30% (anticipation), then fades, shrinks to 0.96 and drifts half-way back toward its opener |
| Confirmation | `.kleaf-dialog-pop.kleaf-dialog-firm` | `ConfirmDialog` | The dialog motion, firmer: scales from 0.97 on ease-out, no overshoot |
| Related pane | `.kleaf-sidecar-pane` | `DialogSidecarHost` | Slides 16px out from behind the host and scales from 0.97 on the spring, 220ms; leaves the way it came, 150ms ease-in, before it unmounts. The host glides to its new place each time (FLIP on the motion tokens) and the quick-add buttons (`.kleaf-sidecar-actions`) follow it in 60ms late |
| Overlay | `.kleaf-overlay` | every modal's dim (`DIALOG_OVERLAY_CLASS`) | Fades, 220ms in, 150ms out |
| Row added | `.kleaf-row-in` | `DataTable` (tables with `getRowId`) | An accent wash that drains in 1.2s |
| Row leaving | `tr[data-row-pending]` | `DataTable pendingRowIds` | Dims to 40% and stops taking clicks at once |
| Press | `active:scale-[0.97]` | `Button` | Gives under the pointer, 90ms |
| Notification center | `.kleaf-notifications` | `NotificationCenter` | Slides 16px in from the right and fades, 220ms ease-out; leaves the same way, 150ms ease-in, then leaves the tab order. The page narrows beside it on the sidebar's padding glide (320ms). Under reduced motion it appears and goes at once |
| Toast | Sileo's springs; leaving `--dur-slow` + `--dur-instant`, ease-in | `Toaster` (`ui/toaster.tsx`) | Sileo draws a toast as a head (a solid badge in the status colour, the title) joined to a body (the description, related actions as small outline buttons, Dismiss included). It takes the app's look through tokens: the floating surface and its edge, the popup radius (6px folded), the floating shadow. Toasts rise into the page panel's bottom-right corner (left of the notification center while it is open); the newest is open, older ones fold to their head until hovered or focused; done, each flies up into the top bar's bell. Under reduced motion it appears and goes without moving |
| Skeleton | `.kleaf-skeleton` | `Skeleton` and the skeleton set | A slow sheen, 1.6s |
| Collapse in place | `CollapsibleRegion` | card details, the toolbar's search | Height and opacity, 200ms |
| Add mark | `.kleaf-animated-plus` | `AnimatedAddIcon`, in a page's primary button only | Lands on the spring when it mounts; turns a quarter while its button is hovered |

Rules: animate transform and opacity only; leave no transform on a settled
element (no permanent `transform-gpu` or `will-change`); what leaves gets
`pointer-events: none` so it never blocks a click; never write a duration or
a curve by hand. Under `prefers-reduced-motion: reduce` every animation and
transition is cut to nothing and skeletons stop their sheen; dialogs, alerts,
the related pane and the overlay only cross-fade (150ms), and the host's
glide is skipped. A modal's exit is a `[data-state="closed"]` keyframe, so
Radix keeps it mounted until the exit has played; never set an
`animation-duration` on one (tailwindcss-animate's `duration-*` does).

## States

Every shared primitive has all of these, so a page never styles a state.
One state scale serves every interactive element: rest, then the hover
wash (`bg-fill-hover`), then the selected wash (`bg-fill-selected`) for
pressed, selected, on and open. A ghost or quiet button, an option row
(`.kleaf-option`), a command row, a nav item (`NAV_ITEM_CLASS`), a table
row, an inset list's row, a radio card and a tab all take the same hover
wash; nothing restates it in a consumer or a global CSS rule.

- **Hover**: the hover wash; text that rests muted turns to the text
  colour. A field or trigger's edge turns `--field-edge-hover`; a checkbox,
  radio or switch's edge or track steps darker (lighter in dark). The
  primary button brightens (`--primary-hover`); a secondary button takes
  `--secondary-hover`.
- **Pressed**: a button scales to 0.97 within 90ms.
- **Focus-visible**: one ring for everything: a 2px `--ring` outline, 2px off
  the element (`:focus-visible` in `index.css`). A text control draws the
  ring colour as its edge plus a 3px halo (`.kleaf-field-control`); an
  element that fills a clipped frame edge to edge (a tab, a sortable header,
  a window button, a table row, a list, a tab panel, a scrolling region, a
  chart, a calendar event, a staff-schedule row) draws the outline inside
  itself. No ring is ever cropped: a ring reaches `--focus-room` (4px) past
  its control, and whatever clips keeps that room. Every scroller has
  `scroll-padding: var(--focus-room)`, so a control scrolled into view (by
  focus or the arrow keys) stops short of its edge; the page panel adds the
  pinned strip to it and a dialog's scroller its pinned footer, so nothing
  focused hides under either. A box that clips only to animate
  (`CollapsibleRegion`) uses `overflow: clip` with
  `overflow-clip-margin: var(--focus-room)`. A list that starts at a
  scroller's edge pads it (the sidebar's links). Never put `overflow-hidden`
  round controls to round a corner. Never add `focus-visible:outline-none`
  with a Tailwind ring: the ring utilities are switched off and the control
  would have no focus at all.
- **Selected**: the selected wash on a pressed toggle (`Toggle`), an open
  menu's trigger, the current nav item (with the heading colour and medium
  weight; no chip, no edge, no shadow); the accent wash on a table row
  (`data-state="selected"`); the active tab is the heading colour over a
  foreground underline; the chosen segment a raised chip; a checked box, a
  radio and an on switch the green (a checked box keeps an `--accent-ink`
  edge so its outline stays 3:1 in light).
- **Read-only**: a field sits on the sunken wash and takes no hover edge.
- **Disabled**: 50% opacity, no pointer. A disabled option in an actions
  dialog stays visible with its reason.
- **Loading**: `Button loading` (a spinner in the icon's place and the
  button keeps its label, or shows the caller's `loadingLabel`; `aria-busy`,
  a second click ignored); `MetricTile loading` (the figure, its line and
  the chart); `DataTable loading`
  (skeleton rows under the real header); `PageSkeleton` and `DetailSkeleton`
  for a page. A spinner is for an action in progress, never for a page or a
  list.
- **Invalid**: the control's edge turns red (`aria-invalid`) and the reason
  sits under it (`FieldError`), named by `aria-describedby`. A refused save
  is still a destructive toast.
- **Empty**: an icon tile, a title, one line and the action, with no frame of
  its own (`EmptyState`; `ZeroState` for a list with no records or a missing record).
- **No match**: the table's own line when filters hide every record.
- **Error**: `ErrorState` with Try again (`DataTable error`; the page shell
  when a page read failed with nothing loaded); `StaleDataNotice` over a
  list whose refresh failed (the page shell draws it from its `reads`).
- **Told**: a toast (`toast()`, the store in `lib/toast.ts`, drawn by Sileo
  in `ui/toaster.tsx`). A confirmation fades after six seconds, paused while
  hovered or focused; an error, and a toast with a live action, stays until
  dismissed (its body has Dismiss; Escape dismisses the focused one). A toast
  about a record or a problem someone can fix carries the actions that lead
  there, in its body: the record's page or its list (`toastLinks` in
  `lib/toast-actions.ts`), History after a deletion (where it can be
  reversed), Settings' About section (`?tab=about`, from `modulePath("settings", "about")` in lib/modules.ts; the update alert), or Try again. Links are kept with
  the toast in the notification history, which the bell's notification
  center lists; a live callback (Try again, Restart to update) is this
  toast's only. The toasts sit in an always-present live region named
  Notifications; each is a group named by its title (Sileo's button holds
  links and buttons, so it leaves the tab order) and its actions are in the
  tab order even folded: focus inside opens the body like hover.

Icon-only buttons: `Button size="icon"` or `"icon-sm"` with an `aria-label`.
The label is also its tooltip (`TooltipLayer`, mounted once in `App`; any
element can carry `data-tip`). Shown after 450ms of hover or at once on
keyboard focus; gone on Escape, press, scroll and pointer-out.

## Pickers

A control that opens a list or a calendar looks like the select, whatever
it opens.

- **The trigger** (`FIELD_TRIGGER_CLASS`, `FieldTrigger` in
  `ui/field-trigger.tsx`) is an input's box: `--control-h` tall, the control
  edge, 6px radius, the input fill, `--control-px` padding, 14px text. The
  value sits on the left and truncates; one 16px icon at half opacity sits at
  the right: the chevron for a list, the calendar for a date, the clock for
  a time. Hover strengthens the edge, focus and an open popover draw the ring-coloured edge, `aria-invalid`
  the red one, disabled is half opacity, an empty one shows its placeholder
  muted. `Select`, the date, date-time, time and range pickers, `EntityPicker`,
  `CountryDropdown` and `CurrencySelect` all use it. The date bars (the
  schedule's day, the calendar's period title, the worked-hours week) are the
  plain-button triggers (`DatePickerField buttonVariant`): the label opens a
  calendar and a picked day goes there.
- **An option row** (`.kleaf-option`, index.css) is as tall as the control
  that opened it, in its 14px text, 8px in from the list's edge. The chosen
  option is ticked on the left (`.kleaf-option-inset` with
  `.kleaf-option-check`, or `CommandCheck` in a command list), so every
  label starts at the same place; a row with a second line grows. The row
  under the pointer or the keys takes the neutral fill; a disabled one is
  half opacity. Select, command lists (entity, country, currency), menus and
  the faceted filters share it.
- **The calendar** (`Calendar`, `.kleaf-cal*` in `ui/calendar.css`) opens under its
  trigger's start edge, with focus on the chosen day (or today) so the arrow
  keys move at once. Its head is the month and year as quiet text buttons
  (a native select over each) with the two arrows at its right; day cells are
  a control square; today is the accent, semibold, with a dot under it; the
  chosen day is filled with the accent; a range fills its two ends and washes
  the days between with `--accent-soft`. Every calendar picker ends on
  `CalendarFooter`: **Today**, always there, then Clear where a picker clears.
  Today picks the business's today (and closes a date picker), keeps the time
  of a date-time picker, and in a range does what a click on today does
  (starts it, or ends it) and turns the months to today. Where the field
  refuses today (`disabledDates`), the button is disabled. An optional date
  (`clearable`) adds Clear.
- **Every date, time and range is picked with these**, never the browser's
  own date or time input. A time of day (`TimePickerField`) opens the
  date-time picker's hour and minute columns alone, seven rows tall, with
  focus on the chosen hour (an empty one opens on its default time, 09:00,
  not midnight); it shows the time in the format locale, and an optional one
  ends on Clear. Each column is a listbox with one Tab stop: the arrow keys
  (looping), Home, End and typed digits pick within it. With an outside label,
  a picker's chosen value is its trigger's description, since the label
  replaces the text as its name. Relative periods (Last 7 days, This week, a dashboard's
  timeframe) stay preset choices in their filter or select; a calendar
  appears only where a day is picked.

## The shell

`Layout` (`src/components/Layout.tsx`) is mounted once above the routes.

```
 ● ● ●  ▢ K           [        ⌕ Search         ]            🔔 3 ─ ▢ ✕   top bar: the title bar, drags the window
 ──────────────    ╭──────────────────────────────────────────────╮   (─ ▢ ✕ on Windows, Linux)
 Dashboard         │     Sales             [Export] [+ Record]    │  head: band + title row, drags the window
 Sales             │                                              │
  Sales            │     [tile] [tile] [tile] [tile]              │  tiles, tabs, toolbars: the content column
  …                │ wide table: the panel's full width           │  the panel scrolls, not the window
 Settings     🔒   ╰──────────────────────────────────────────────╯
```

- **Top bar** (48px, the window's width). It has no fill: it sits on the
  window's canvas, as the sidebar does, and it is the window's title bar
  (it drags the window; its buttons do not). Three parts, on a grid whose
  side columns are equal, so the search stays centred on the window:
  - Left: room for the traffic lights on macOS (84px), then the sidebar
    toggle and the logo (it goes to the dashboard). The toggle is the only
    one: it stays where it is with the sidebar hidden, says what it will do
    ("Collapse sidebar", "Expand sidebar"), carries `aria-expanded` and
    `aria-controls`, and keeps focus while the sidebar moves. A short
    hairline under this part (16px in, 208px long) separates it from the
    sidebar; it fades away with the sidebar.
  - Centre: the search, a command-centre field 192-512px wide and 32px tall
    (a hairline edge on the sunken wash, the hover wash under the pointer,
    the magnifier and "Search" centred; no shortcut is drawn, it carries
    `aria-keyshortcuts`). It opens the command palette, as Ctrl/Cmd+K does;
    "/" still focuses a page's visible search field.
  - Right: the notification bell (the unread count in a green pill beside
    the bell, never over it, and in its name; `aria-expanded` and
    `aria-controls` for the notification center), then, on Windows and
    Linux, the window buttons in the corner.
- **Sidebar** (240px, or hidden), under the top bar. It has no fill and no
  edge: it sits on the window's canvas. Hidden, it slides away and leaves
  nothing behind (no icon rail): the panel takes the window's width. The
  choice is remembered on this computer. It lists every module,
  grouped (`src/lib/modules.ts`): Dashboard; Sales (Sales, Invoicing,
  Quotes, Customers, CRM, Register closure); Stock (Products & Services,
  Inventory); Purchasing (Suppliers & Orders); Schedule (Calendar,
  Appointments); Workshop (Vehicles); Stays (Accommodation); Business
  (Reports, History, Working personnel, Locations). A group's heading folds
  it (remembered on this computer); folded, it still shows the page you are
  on. Foot: Settings (its sections: Business, Documents and taxes, This
  computer, Security and data, About), Preferences (a popover: theme,
  corners, language) and Lock. Every link is a nav item (`NAV_ITEM_CLASS`):
  muted at rest, the hover wash under the pointer, and the current page
  (`aria-current="page"`) on the selected wash in the heading colour at
  medium weight, flat. A pinned page is a tile with the same states and a
  hairline. Up, Down, Home and End move between links; the master key plus
  a number jumps to one of the first ten modules, in sidebar order (no
  numbers are drawn).
- **Page panel**. The page lives in a card-surface panel with a hairline
  edge and 12px corners, right under the top bar and inset 8px from the
  window's right and bottom
  (`.kleaf-shell-panel`, `[data-shell-scroll]`). The panel is the page's
  scroll container (the window never scrolls); a new page starts at its
  top. Its scrollbar starts under the pinned strip.
- **Notification center** (`NotificationCenter`,
  `components/notifications/`, `#kleaf-notifications`). The bell's panel:
  a card like the page panel (card surface, hairline, 12px corners), right
  under the top bar and inset 8px from the window's right and bottom,
  352px wide. From a 1360px window it sits beside the page, which narrows
  to make room (`--notifications-room`, the same padding glide as the
  sidebar); below that it lies over the page with the floating shadow.
  Toasts always move left of it. Its head (48px, like the pinned strip):
  "Notifications", then Mark all read, Clear all (confirmed) and Close. Its
  list is every notification the business file keeps, newest first, under
  day headings (Today, Yesterday, then the date): a green dot and a
  medium title while unread ("Unread" for screen readers), the kind's
  icon in its status colour, the body (a Needs attention row is worded in
  the window's language, `lib/attention-detail.ts`), the time ("now", how
  long ago today, the time of day before), the related actions as small
  outline buttons, and Dismiss. Opening it marks nothing read; an action,
  Dismiss or Mark all read does. An action opens its route, marks the row
  read and closes the panel. It has a skeleton while it loads, Couldn't load
  data with Try again, and No notifications when empty. It is not modal:
  focus moves into it when it opens; Escape (from inside it), Close and the
  bell close it, and focus goes back to the bell. It stays open across
  navigation.
- **Page head** (`.kleaf-page-head`, the `<header>`). A 64px band whose
  last 48px is the title row: the page's title (its one `h1`, 28px) or, on a
  detail page, its breadcrumbs; then the page's actions, primary last. The
  16px above the title row keep it clear of the panel's top edge. The title is the largest
  heading in the shell: a detail page's record name and a tile's figure are
  22px (only a hero tile's one figure is larger, as a number, not a
  heading), section titles 15px. The
  head is sticky with a negative top, so when the page scrolls the band
  goes with it and the title row stays as a slim pinned
  strip (a frosted card fill, a hairline under it, the title at 15px):
  "shrink and stay". The tiles start 24px under the title row. A page never
  renders its own title bar: `PageHeader` (through `ServicePageShell`) hands
  the title over, and `useSetPageActions` the actions.
- **Page**. `ServicePageShell` lays out a refresh error, the metric tiles
  and the content, in that order, and shows the skeleton or the failed-load
  state instead when the page says so. It keeps to the content column
  ("Page width").

There is no Operations card page: `/operations` redirects to the dashboard.

### The window's title bar

The window has no native frame on any OS (`desktop/window-chrome.ts`). The
top bar and the page head are `-webkit-app-region: drag` (`.kleaf-drag`),
as is the gate's logo bar;
every control inside them, and every layer that can open over them
(dialogs, overlays, popovers, toasts, the tooltip, the notification center), is `no-drag`, or the OS
would take its clicks for a drag. Double-clicking a bar maximises as the OS
does.

| | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Frame | `titleBarStyle: "hidden"` | `frame: false` | `frame: false` |
| Window buttons | The traffic lights, at 16,17 (centred in the 48px bar): at the top bar's left end, in the gate's logo bar when locked | The app's own, at the top bar's right end, in the window's corner: minimise, maximise or restore, close | As Windows |
| Room left for them | 84px before the sidebar toggle (and before the gate's logo); none in full screen | The top bar's grid gives them their column; nothing else reaches the corner | As Windows |
| Menu | The system menu bar | The menu button before the window buttons: New window, Open business file…, Lock, Quit, with their shortcuts | As Windows |
| Close on hover | The OS's | Red (`#c42b1c`), white glyph | As Windows |

The window buttons (`WindowControls`) are 46 by 48px, named, focusable,
and carry a tooltip; maximise becomes Restore while the window is maximised
or full screen. The menu button runs the application menu's own items
(`kleaf:menu-command`), so the keyboard shortcuts and the button can never
drift apart. `KLEAF_WINDOW_CONTROLS=custom` draws the app's own buttons on
macOS, which is how the tests and screenshots reach them there. Windows and
Linux are verified by reading and by that macOS run only: resizing from the
edges, Aero Snap by dragging and by Win+arrows, the menu's accelerators
without a menu bar, the red close hover and dragging the window by the
pinned strip of a scrolled page still need a run on those systems
(`docs/packaging-spike.md`). Hovering maximise does not open Windows 11's
snap-layout flyout; that needs the OS's own button.

## The gate

Setup, unlock and restore are one stage that stays mounted
(`BusinessFileGate.tsx`, `src/gate.css`): a logo bar, a mosaic of rounded
tiles drawn on a canvas (`UnlockPattern.tsx`), and a centred panel that sits
on the mosaic's grid, two cells wide and a whole number of cells tall. Each
screen only supplies the panel's content and its own way of splitting the
tiles. The panel and the bar use the window background; tile surfaces and
seams use the card and hairline colours, in both themes. Tall forms keep
three rows of the grid, so an error line never resizes the panel, and the
window scrolls when space is short.

The bar is the window's title bar, so it holds only window things: the logo,
the theme and the language. Everything a screen offers is in the panel,
where the eye and the pointer already are:

| What | Where |
| --- | --- |
| Back | Always the end of the panel's top row: beside the step count in setup, alone on a screen outside it (Restore). A text link, with no fill to hover. |
| The primary action | The panel's foot, full width. |
| A way past it (Not now) | A ghost button under the primary action, with the line that says what skipping means. |
| The other ways in (open a business file, create one, restore a backup) | Quiet text links under a hairline at the very foot, and only the ones that make sense from that screen: none in the middle of setup or on Restore. |

### Gate motion

The gate has four moves. Each is a single piece: everything that changes in
it starts together and keeps time from the motion tokens (the canvas reads
them too).

| Move | What happens |
| --- | --- |
| Arriving (the window opens on the gate) | The splash stays until the first screen is known. Then the tiles grow in, in a ripple out from the panel (`--dur-slow` each, the ripple one and a half times that), while the panel and the bar's tools fade in and the screen's content rises into place. |
| A step | The content that leaves slides out the way the flow is going (`--dur-fast`, ease-in; forward goes left, Back goes right). It is a picture of the old content: inert, hidden from assistive tech, removed when it has left. The new content follows it in from the other side, its parts a beat apart (`--dur-med`, ease-out). The panel glides to its new height (`--dur-slow`, ease-in-out) and the mosaic follows its top edge, so they move as one. Each cell whose tiles differ flips to the new ones in a ripple out from the panel (inward on the way back); cells that split the same way stay still. The step bar stays put and fills. |
| Inside a screen (an error line, a second field) | It appears. No animation. |
| Opening (the business file unlocked) | The gate stays over the app, out of reach, for one scene: the app mounts beneath it while the panel sinks (`--dur-slow`), then the whole gate lifts toward the viewer and dissolves (`--dur-scene`). Beneath it the top bar and sidebar fade up and the page settles into place; the page's own page-in animation is held back so the two never compete. |

`--dur-scene` (480ms) is the one duration longer than `--dur-slow`: it is
only for a move the entire window takes part in.

With reduced motion nothing travels: the tiles are drawn in their final
state, a step and the opening are short cross-fades.

Rules for anyone changing a gate screen:

- Use `Screen` for every screen and give it its own `pattern`. A new pattern
  is what makes it a new screen arriving; do not key or remount the stage.
- Do not animate a screen's parts yourself. `gate.css` staggers the direct
  children of the fields block and then the primary action.
- The panel must not be moved with a transform: the mosaic hangs from its
  corner.

## Recipes

Every module follows these. Customers is the reference: read
`features/customers/CustomersPage.tsx`, `features/customers/CustomersTable.tsx`,
`features/customers/CustomerDialog.tsx` and
`features/customers/CustomerDetailPage.tsx` before starting a module.

### 1. List page

```tsx
useSetPageActions(<>…secondary buttons… <AddRecordButton kind="customer" onClick={add} /></>);

<ServicePageShell
  module="customers"
  reads={[customersRead]}
  metrics={<div className="kleaf-metric-grid"><MetricTile … /></div>}
>
  {data !== undefined && rows.length === 0
    ? <ZeroState icon={<StaticModuleIcon module="customers" />} title=… description=… action=… />
    : <CustomersTable … />}
</ServicePageShell>
```

Checklist:

1. `ServicePageShell` gets `title` only: no `description`, no kicker, no
   accent. The title equals the sidebar label.
2. Page actions go to the page head through `useSetPageActions`: outline
   buttons first, the one primary (green) button last, each with an icon.
   Nothing in the page repeats them.
3. Metric tiles are optional, four at most, in `kleaf-metric-grid`, with
   neutral icons. No tile if the number does not change what someone does.
   Each tile follows "Metric tiles" below.
4. No `SectionHeader` between the tiles and the table on a page with one
   list. A tabbed page keeps one per tab, and its label never restates the
   page or tab name.
5. The table is the `ui/data-table/` kit: `DataTableToolbar` as its child
   (search, faceted filters, Columns; every list is table-only, no card view),
   single-line rows, `getRowId`, actions pinned right as always-visible
   `IconActionButton`s (`ui/icon-action-button.tsx`) inside `DataTableRowActions` (three at most;
   the rest behind a last "More actions" button that opens an
   `ActionsMenu`), `onRowClick` to the detail page where one exists, else
   to the most obvious action (edit, or expanding the row). A
   status changed from the list is a `StatusSelect` in its cell, not a row
   action.
6. One home per state: the shell reads them from the page's `reads` (the
   `useRpcQuery` results): loading is its skeleton, a failed first load its
   `ErrorState` whose Try again refetches the failed reads, a failed refresh
   its `StaleDataNotice` over the old rows; an
   empty dataset is `ZeroState` with the action that adds the first
   record, no match is the table's own line.
7. A delete marks its row pending (`pendingRowIds`) until the list is read
   again; a refusal clears it.
8. Row checkboxes only on a list with a bulk change (`selectColumn`,
   `BulkChangeButton`): its dialog says how many records change, and shows the
   first new prices, before it saves.

### Metric tiles

`MetricTile` (`ui/metric-tile.tsx`) is the one tile primitive, in a family
of seven `variant`s. Every variant shares the frame: top left a grey icon
and the label (two lines at most); top right, when the figure depends on
time, the period switch, a small ghost button that names the period and
cycles it on each press (All time, Today, 7 days, 30 days, in that order,
as far as the tile has them); under them the figure, with a smaller `unit`;
then what the variant draws, sitting on the tile's floor. The variants
differ in layout and weight, so a row reads as a hierarchy, not four copies
of one card. Pick per metric; never pick a variant for variety alone.

| Variant | For | Layout |
| --- | --- | --- |
| `standard` (default) | A sum over days, a count, a plain amount | Figure, its line, a small chart beside it (under it when narrow); no chart is fine |
| `hero` | The one figure that matters most on the page; at most one per grid, first | Two columns wide; a 32px figure with the change on the span before (`change`); a 72px chart across the tile, beside the figure when the hero has a row to itself |
| `progress` | A part of a whole (active of all, open of all) | The figure with `unit={ofTotal(…)}` ("42 of 120"), a full-width `Meter` with its share |
| `breakdown` | A whole and its parts (quotes by status, card and cash) | The figure, a split bar and a legend naming each part with its figure (`Breakdown`); the legend is text |
| `attention` | Records that want something done (low stock, drafts, follow-ups due) | The count and the first records by name with a detail (`items`, three lines at most, then "N more"); tinted amber or red (`tone`) while it has any, "All clear" when it has none |
| `compare` | This span against the one before (this month, the average sale) | The figure and its change, two labelled bars on one scale (`CompareBars`) |
| `status` | A short fact: a date, a name, a reading, a small count | The value at text size on the quiet grey surface, its line under it; no chart |

- **Periods.** A figure that is a sum over days takes `periods`, built with
  `seriesPeriods` from a daily series (`lib/metric-series.ts`): each period's
  total, the span before it as the line ("Yesterday …", "Previous 7 days
  …"), the two as `change` and its days as the chart. A figure that has
  always been all-time keeps that as its first period, so the tile opens on
  the figure it always showed. A count of things as they are now (open
  orders, VIP customers) has no switch. Days are business days: the
  business time zone decides where midnight falls. Everything a variant
  draws belongs to the view (`items`, `chart`, `change`), so a period can
  differ: Register closure's mismatch tile lists its closures under All
  time and draws bars per day.
- **The picture fits the meaning.** `Sparkline` (a line with a soft area)
  for money over time; `DayBars` for counts per day (today's bar is the
  accent, `current` moves it for a series that looks ahead); `DayChecks`
  for a daily routine done or not (the register closed); `DotGrid` for a
  count out of a small whole; `Meter`, `Breakdown` and `CompareBars` for
  their variants. The accent draws the data; success, warning and danger
  only where the picture is about that status (paid against owed, overdue,
  low stock). No chart is better than one that repeats the chart under the
  tiles or mixes currencies. Charts are `aria-hidden`: the figure and its
  line carry the meaning; a breakdown's legend, a meter's share and an
  attention tile's records are text, and a linked tile is described by them.
  A variant never drops a figure the tile showed: where its chart does not
  print a share or a count, the line does (`shareOfTotal`). An empty
  series still draws its frame (a flat line, stubs, empty rings).
- **The change.** `change: { current, previous }` shows on hero and
  compare tiles as a signed share with an arrow, green up and red down;
  nothing when there was nothing before. Only for figures where up is good,
  and only like for like: the month so far against a whole month gets no
  change (Dashboard's This month shows its two bars without one).
- **Opening the list.** `to` makes the whole tile one link (another page);
  `onSelect` makes it one button (the list on this page: its tab, and the
  filter the figure stands for through the table's `filterRequest` or the
  page's own filter state; a request applies once, so a tab shown again
  starts unfiltered; another page's list takes it in the link, as the
  dashboard's Outstanding payments does with `?status=`). One focus stop, the ring round the whole tile,
  the border darkens under the pointer; the period switch stays its own
  control. An attention tile's records are not links of their own. Where
  the list has no matching filter, the tile opens it unfiltered or not at
  all; never invent a filter for a tile.
- **Layout.** In a grid the tiles are subgrids, so a row's labels line up
  whatever wraps, and every figure's line box ends at the same height
  whatever its size, so figures share a baseline. A narrow standard tile
  stacks figure, line and chart; once it has 18rem (a row of two or three)
  the chart moves beside the figure. A row of two or three tiles shares the
  width. Four tiles whose figures carry a second one beside them (Profit's
  margin and total) stay two across under 60rem: `data-figures="long"` on
  the grid. A hero takes a row of its own under 60rem of content (a 1024px
  window), the others sharing the row under it; from 60rem it is two
  columns of one row (2 + 1 + 1 + 1). `loading` holds the figure, the line
  and the chart with skeletons.

| Page | Tiles (variant) |
| --- | --- |
| Dashboard | Sales (hero), This month (compare), Outstanding payments (breakdown: unpaid, paid bills), All time income (standard) |
| Sales | Total revenue (hero), Total transactions (standard), Average transaction (compare), Customers with sales (progress); Tax summary: VAT collected (progress of gross), Net sales, Gross (standard); Profit: Net sales, Gross profit (standard), Cost not known (progress of net sales), Expenses (standard) |
| Invoicing | Invoiced this month (hero), Generated invoices (standard), Total invoiced (standard), Drafts to issue (attention) |
| Quotes | Quotes (breakdown by status), Open (progress), Accepted (progress), Open value (standard) |
| Customers | Total customers, New this month (standard), VIP Customers (progress), Avg purchase value (status) |
| CRM | Open leads (progress), Pipeline value (standard), Won (breakdown: won, lost), Follow-ups due (attention) |
| Register closure | Total declared sales (hero), Total card sales (breakdown: card, cash), Total cash sales (progress of both), Total cash mismatch (attention, red) |
| Products & Services | Store catalog (breakdown: products, services), Only active, Only inactive (progress), Template library (status) |
| Inventory | Active items (progress), Low stock (attention), Out of stock (progress, red), Inventory value (status) |
| Suppliers & Orders | Total suppliers (status), Active orders (progress), Received (standard), Pending value (standard) |
| Appointments | Upcoming this week (standard), Open appointments (progress) |
| Vehicles | All vehicles (breakdown: rental fleet, dealer stock), Active repair orders (progress), Upcoming this week (standard), Listings available (progress) |
| Accommodation | Total bookings (standard), Confirmed (progress) |
| Reports | Total, Average (standard), Groups, Records (status) |
| Working personnel | Total personnel (standard), Active personnel, On leave (progress), Ending soon (attention) |
| Locations | Locations (standard), Warehouses, Stores (progress), Default location (status) |
| Customer page | Total spent, Avg. Purchase (standard), Customer since, Last purchase (status) |
| Supplier page | Open orders (progress), Pending value, Purchase volume (standard), Last order (status) |
| Vehicle page | Mileage (status), Repair orders, Appointments (standard with dots), Next service due (status) |

### 2. Form dialog

```tsx
const uid = useId();
const fields = useFieldRegistry();
useFormFill(open, [customer], () => {
  setErrors({});
  setFullName(customer?.full_name ?? "");
  // …every field, blank defaults included
});

const submit = async () => {
  const refused = { fullName: fullName.trim() ? undefined : t("Customer name is required") };
  setErrors(refused);
  if (refused.fullName) return void fields.focusFirstInvalid(refused);
  // …save, then onSaved?.(saved) and onClose()
};

<FormDialogShell open={open} onClose={onClose} fields={fields} size="3xl"
  title={dialogWording("customer", !customer).title}>
  <div>
    <FieldSection title={t("Basic info")}>
      <Field name="fullName">
        <FieldLabel htmlFor={`${uid}-fullName`}>{t("Full name")} <span className="kleaf-dialog-required">*</span></FieldLabel>
        <Input id={`${uid}-fullName`} aria-required="true" aria-invalid={errors.fullName ? true : undefined}
               aria-describedby={errors.fullName ? `${uid}-fullName-error` : undefined} … />
        {errors.fullName && <FieldError id={`${uid}-fullName-error`}>{errors.fullName}</FieldError>}
      </Field>
    </FieldSection>
    <FieldSection title={t("Contact details")}>…</FieldSection>
  </div>
  <FormDialogFooter>
    <Button type="button" variant="outline" onClick={onClose}><XIcon />{t("Cancel")}</Button>
    <Button type="submit" onClick={() => void submit()} loading={saving}><FloppyDiskIcon />{t("Save")}</Button>
  </FormDialogFooter>
</FormDialogShell>
```

The shell owns the modal (`open`, `onClose`, which Escape and the X also
run), never a `Dialog` around it. The body is a `div`, never a `<form>`.
Ids come from `useId`, so a dialog opened beside its host never shares one.
A confirmation is a `ConfirmDialog` (`DeleteConfirmDialog` for a delete),
never a `FormDialogShell` with its own buttons.

Checklist:

1. One scrolling page of `FieldSection`s, never tabs; nothing is hidden
   behind a tab. What is rarely changed folds into a `CollapsibleRegion` at
   the end of its section.
2. The title is the action, the kind's `dialogWording` (`lib/record-wording.ts`):
   "Add customer" for a new record, "Edit customer" for a saved one; the save
   button reads "Add customer" or "Save changes". No icon, no module, no
   tinted badge beside it.
3. Fields: `Field` + `FieldLabel` + the control; two columns
   (`grid grid-cols-2 gap-4`) for short fields, full width for long ones.
   Required fields carry `kleaf-dialog-required` and `aria-required`. Help
   under a control is `FieldHint`; a switch or checkbox with its label is
   `FieldToggle`; a document's lines (a sale, a quote, an order) are the
   `ui/line-items.tsx` set with its totals under the list.
4. Validation is inline: on submit, set `aria-invalid` and put a `FieldError`
   under the field, named by `aria-describedby`; clear it as the person
   types; focus the first invalid field. A value that only looks wrong gets a
   `FieldWarning` and still saves. A refused save is a destructive toast.
5. `FormDialogFooter` is the shell's last child, a sibling after the
   sections (never inside a `space-y-*` wrapper). It is sticky and
   right-aligned: Cancel (`outline`), then the one primary button, each with
   its icon. The primary is `type="submit"` and saves on click; Enter
   presses it from a field, Escape runs `onClose`.
6. A destructive action (Delete, Cancel order) is separated: at the footer's
   leading edge with `className="mr-auto"` and `variant="danger"`, or in its
   own last section; it always confirms
   (`DeleteConfirmDialog`).
7. While saving, the primary button is `loading`; nothing else changes.
8. A dialog that only shows a record uses `allowDismiss`; one with a form
   does not.
9. No sizing of its own beyond `size` (`md` to `4xl`, never a `max-w-*`): the
   shell caps the height at the viewport and the body scrolls only when the
   form is taller than that, its edge fades showing only while there is more
   to see. The scroll body keeps 12px of room on every side (inside the
   dialog's padding), so focus rings, halos and hit areas at an edge are
   never cut and never make a form that fits scroll. No `max-h`, `overflow`
   or padding hacks per dialog, no `before:right-0` guards; a list inside a
   dialog that needs its own cap (a timeline, a preview table) takes a
   `max-h-*` on that list.

### 3. Detail page

```tsx
<ServicePageShell
  breadcrumbs={<Breadcrumbs items={[{ label: t("Customers"), to: "/operations/customers" }, { label: customer.full_name }]} />}
  media={<ProfileAvatarButton … />}
  title={<span className="inline-flex flex-wrap items-center gap-2.5">{customer.full_name}<CustomerSegmentBadge … /></span>}
  description={<DetailFacts items={[{ label: t("Code"), value: customer.id }, { label: t("Type"), value: … }]} />}
  reads={[customerRead, invoicesRead]}
  metrics={<div className="kleaf-metric-grid">…</div>}
>
  <section>…a chart or a related list…</section>
  <section className="grid grid-cols-2 gap-4 xl:grid-cols-3">
    <Card><CardHeader><CardTitle>{t("Business details")}</CardTitle></CardHeader>
      <CardContent><FactList items={[…]} /></CardContent></Card>
  </section>
</ServicePageShell>
```

Checklist:

1. `breadcrumbs` is a `Breadcrumbs` of two levels: the module (a link) and
   the record. No "Operations" level. The page head shows it; the record's
   heading stays in the page as the `h1`.
2. The heading: `media` (an avatar or icon tile), `title` (the name, plus
   one status badge at most), `description` as `DetailFacts` (five facts at
   most: code, type, a date).
3. Edit is the page's primary action in the page head. Other actions are
   outline buttons before it.
4. `metrics`: four tiles at most, across the page.
5. Sections follow: related lists as plain `DataTable`s (their page
   controls appear only when the list is longer than a page) under a `PageSection` title, facts as `FactList` in a `Card`
   with a `CardTitle`, two cards across below a 1280px window and three from
   there, so a value (an email) is never cut in a 1024px window. No icon, watermark or tint per fact row.
   A record that holds photos and PDFs lists them in a `FilesSection`, before its notes.
6. Loading is `DetailSkeleton` (the default once `breadcrumbs` is passed); a
   missing record is a `ZeroState` in the content with a button back to the list.

### 4. Settings page

```tsx
<ServicePageShell title={t("Settings")} width="narrow">
  <SettingsStack>
    <SettingsSection title={t("Business profile")} description=… actions={<Button>…</Button>}>
      <SettingsPanel>
        <SettingsRow title={t("Company name")} description=…><Input … /></SettingsRow>
        <SettingsRow title=… stacked>…a wide control…</SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  </SettingsStack>
</ServicePageShell>
```

Checklist:

1. A stack of `SettingsSection`s (`ui/settings-panel.tsx`), each one
   `SettingsPanel` of `SettingsRow`s: label and one-line description on the
   left, the control on the right; `stacked` for a control too wide to sit
   beside its label. No cards of cards.
2. `width="narrow"` on the shell.
3. A switch or select that saves on change says so with a toast; a section
   edited as a whole has one Save in its header (`actions`), disabled until
   something changed.
4. An empty section shows `SettingsEmptyState`.
5. A dangerous setting is its own last section, with the reason in its
   description and a confirmation.

### 5. Multi-step flow

```tsx
<StepProgress step={2} total={4} />
…this step's fields…
<Button className="w-full">{t("Continue")}</Button>
```

Checklist:

1. One decision per step; four steps at most where possible.
2. `StepProgress` at the top of the step's card says "Step n of N" over a bar
   per step, so the end is in sight from the start.
3. One primary action per step, named for what it does ("Create business
   file"), not "Next" when it commits something. Back is a quiet button, and
   going back keeps what was typed.
4. Validate when the step is left, under the field.
5. The last step ends on a clear state: the thing made, its name, and where
   the person is now (the gate ends on the dashboard). What cannot be undone
   (the recovery key) is confirmed with a checkbox before the action enables.
6. In the app (not the gate), a flow is a dialog with `FieldSection`s if it
   fits one page; use steps only when a later step depends on an earlier
   answer (the import dialog).

## Anti-patterns

The rollout removed these; review rejects them.

1. **Tabs inside a form dialog.** Fields behind a tab are forgotten. Use
   `FieldSection`s.
2. **The accent on every row** (a green "Active" badge on every record).
   The accent is for the one status that matters; the common status is
   neutral (`secondary` or `outline`).
3. **A section label over the only list of a page.** Keep one per tab at
   most.
4. **Two-line table cells** (cost over sell price) and **more than three row
   buttons.** One line per row; the rest go behind "More actions".
5. **Hand-built breadcrumbs**, or ones that start at "Operations". Use
   `Breadcrumbs`, two levels.
6. **Decoration that is not information**: watermark icons, a tinted icon
   tile per fact row, boxes inside cards, dashed "empty" boxes. Use
   `FactList`, `EmptyState` and plain sections.
7. **"Loading…" text or a spinner for content.** Use the skeleton set or
   `DataTable loading`.
8. **A hand-rolled busy button**
   (`{busy ? <LoadingSpinner /> : <FloppyDiskIcon />}`). Use
   `Button loading`.
9. **Icon-only buttons named only by `title`**, or not at all. Give each an
   `aria-label`; the tooltip follows (a `title` as well doubles it).
10. **Hand-built empty states** (an icon and two paragraphs in a div). Use
    `EmptyState` or `ZeroState`.
11. **`focus-visible:outline-none` with a ring utility.** The control ends up
    with no focus indication. Remove both; the global outline applies.
12. **`transition-all`, `duration-200`/`300`/`500` and hand-written curves.**
    Use the duration and easing tokens, and name the properties.
13. **A search field and filter row hand-placed over a table.** Use
    `DataTableToolbar`, or `FilterToolbar` on a board or calendar.
14. **Uppercase eyebrow text as a section title.** A section title is
    `SectionHeader`; the eyebrow is for a table group label only.
15. **A greeting or a sentence as the page title.** The title is the page's
    name; the dashboard's greeting is a section inside it.
16. **In-page buttons that repeat a page-head action**, and page actions
    built as a row of same-weight buttons. One primary, the rest outline,
    all in the page head.
17. **Status drawn with palette colours.** Use a `Tone` (`ui/tone.ts`).
18. **A picker trigger built from an outline button**, or a list whose rows
    set their own height and padding. Use `FieldTrigger` (or
    `FIELD_TRIGGER_CLASS`) and `.kleaf-option` ("Pickers").

## Do

- Use the tokens and primitives; restyle in the primitive, never per page.
- Keep one primary (green) button per screen or dialog. Everything else is
  outline or ghost.
- Put a dialog's actions at its trailing edge, primary last, and group a long
  form into `FieldSection`s.
- Open a list as a table, with single-line rows, muted headers and quiet row
  actions that take colour on hover.
- Check both themes, and add a pair to `theme-contrast.test.ts` for any new
  text-on-surface combination.
- Check a page at 1024, 1440 and 1920px wide.

## Don't

- Don't add a second accent, a module colour, a gradient fill or a
  decorative tint. Status colours are for status.
- Don't use a shadow to separate surfaces at rest, or a border heavier than 1px.
- Don't round a control more than 6px, a menu more than 8px or a card more than 12px.
- Don't set body text at weight 400 or track it wider than 0.
- Keep running text on a solid surface.
- Keep page content and header actions within the shared content column.
- Don't load a font, image or icon from the network: everything ships in the app.
- Don't mark anything over the title bar as draggable, and don't leave a
  layer that opens over it without `no-drag`.
- Don't scroll the window or listen to its scroll: the page panel
  (`[data-shell-scroll]`) is what scrolls. Something sticky under the head
  sticks at `top: var(--page-strip-h)`.
