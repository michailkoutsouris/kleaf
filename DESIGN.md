# LM Korvin design system

One system for the whole app: white surfaces on a cool canvas, hairlines in
place of shadows, near-black text, and one accent. This file is what the
rollout is held to. The tokens are CSS variables in `src/index.css`; the
primitives that use them are in `src/components/ui/` (`AGENTS.md`, "Shared UI
primitives").

Status: **stage 1 is done.** The shell (sidebar, top bar, frameless window),
the gate, the motion system, the states of every shared primitive and the
recipes below are built, and Customers (list, dialog, detail page) is the
reference implementation. Every other module has inherited the shell, the
tokens and the primitives and is still to be moved onto the recipes
(stage 2): follow the checklists here literally.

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
  grows out of the control that opened it (`.korvin-pop`); a dialog arrives
  from the direction of what opened it and settles in the centre
  (`.korvin-dialog-pop` with `lib/opened-from.ts`); a page rises 6px into
  place under a top bar that never moves.
- *Squash and stretch, exaggerated feedback*: a button gives under the
  pointer (scale 0.97 within 90ms). A row just added to a table is washed
  with the accent for a moment so the eye finds it (`.korvin-row-in`).
- *Anticipation, follow through*: a row being deleted steps back at once and
  leaves when the business file confirms (`pendingRowIds`); the add mark
  lands with the one overshoot (`--ease-spring`).
- *Secondary action*: an icon tilts once when its button has been hovered for
  150ms (`.korvin-animated-icon`). That is the only decorative motion.
- *Pose to pose*: states are distinct poses (rest, hover, pressed, focused,
  selected, disabled, loading); only the change between two is animated.
- *Purposeful*: no motion loops, none delays input (what leaves stops taking
  the pointer at once), and all of it stops under `prefers-reduced-motion`.

**UX psychology.**

- *Fitts*: the primary action is always the last button at the top-right of
  the page or the bottom-right of a dialog, with a 40px hit area; row actions
  sit at the row's end, always visible; every target is at least 32px.
- *Hick, Miller, Pareto*: the sidebar's eighteen modules are in seven groups
  of one to six; a group folds away what a business does not use. A table
  shows three row actions at most; the rest go in an actions dialog. A page
  has one primary action.
- *Jakob, consistency, predictability*: sidebar left, title top-left,
  actions top-right, search on Ctrl/Cmd+K, Esc cancels, Enter confirms. The
  window buttons are where each OS puts them.
- *Frequency of use, serial position*: groups and items are ordered by how
  often they are reached (selling first, setup-like records last); Settings
  and Lock are anchored at the bottom.
- *Gestalt*: fields are grouped into titled sections divided by hairlines;
  space separates groups and proximity ties a label to its control.
- *Von Restorff*: one cobalt button per screen. A badge takes the accent only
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
  watermark icons, gradients or tinted panels.
- *Peak-end*: a flow ends on a clear state: the dialog closes, the row
  appears highlighted and a toast names what was saved.

**Visual design.** Hierarchy comes from weight and size on a short scale (the
type table), depth from three elevation levels, rhythm from the 4px grid,
alignment from one content column per page. Every value is a token.

**Usability.**

- *Progressive disclosure*: a list opens as a table with the columns that
  matter; more columns, the card view and filters are one click away. A long
  form is one scrolling page of sections, never tabs that hide fields.
- *Recognition over recall*: every icon-only button has a name and a tooltip;
  shortcuts are shown on the button they trigger (`Esc`, `↵`, `⌘K`).
- *Error prevention and contextual feedback*: a wrong field says so under
  itself; a destructive action is separated from the rest and confirmed; a
  refused save is a toast with the reason.
- *User control*: Cancel is always there; when a dialog closes, focus goes
  back to the button that opened it (`ui/return-focus.ts`, built into
  `DialogContent`, `AlertDialogContent` and the sidecar host); a dialog with a
  half-filled form does not close on a stray click; the sidebar, its groups,
  the theme and the corners are the person's choice and are remembered on
  this computer.

**Technical UX.** WCAG AA contrast in both themes; one focus ring; full
keyboard reach (skip link, arrow keys in the sidebar, Tab order follows the
page); the layout holds from a 1024px to a 1920px window; reduced motion is
honoured; loading is a skeleton of the real layout; every primitive has every
state.

## Colour tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--background` | `#f4f5f6` | `#101113` | The canvas: the window behind every page, the sidebar and the top bar |
| `--card` | `#ffffff` | `#1c1d1f` | Surfaces: cards, tables, dialogs, the gate's form, the current sidebar item |
| `--popover` | `#ffffff` | `#232529` | Menus, popovers |
| `--secondary` | `#eeeff1` | `#2e3238` | Hover and selected fills, neutral chips, the table header tint, skeletons |
| `--input` | `#ffffff` | `#17181a` | The fill of a control |
| `--border` | `#e4e7ec` | `#2e3238` | The hairline: card edges, row dividers, separators |
| `--border-strong` | `#d3d8df` | `#3f4550` | A control's edge (`border-input`), outline buttons |
| `--foreground` | `#1c1d1f` | `#eeeff1` | Text and headings; the tooltip's fill |
| `--secondary-foreground` | `#2e3238` | `#eeeff1` | Field labels, text on neutral fills |
| `--muted-foreground` | `#636b79` | `#9aa3b1` | Secondary text, column headers, placeholders, every resting icon |
| `--primary` / `--accent` | `#2468e8` | `#538bf3` | The accent: the primary button, links, focus, the active step |
| `--primary-hover` | `#1754cf` | `#6e9ef7` | The primary button under the pointer; text on the accent wash |
| `--primary-foreground` | `#ffffff` | `#101113` | Text on the accent |
| `--accent-soft` | `#e4edff` | `#122649` | The accent wash: selected rows, the accent badge, a row just added |
| `--destructive` | `#d32222` | `#ed5a5a` | Errors and destructive actions |
| `--success` | `#147b3b` | `#2abb62` | Success figures and badges |
| `--warning` | `#ce7f09` | `#f8ae1b` | Warning fills; warning text is `--warning-foreground` on `--warning-bg` |
| `--overlay` | `#101113` | `#090a0b` | The dim behind a dialog (35% light, 70% dark) |

The reference cobalt is `#266df0`. The light token is two points deeper so
link text keeps 4.5:1 on the canvas and white keeps it on the button. The grey
of secondary text is a step deeper than the reference slate for the same
reason. In the dark theme the accent is lighter and takes dark text.

Semantic tones for a chip or an icon tile come from `ACTION_TONES`
(`ui/actions-dialog.tsx`): `neutral`, `info`, `success`, `warning`, `danger`.
Tailwind palette colours (`emerald-500`, `amber-600` and the like) are not
used anywhere; a vehicle's paint swatch is the one exception, because there
the colour is the data.

## Type

Inter (variable, with its optical-size axis) for everything; JetBrains Mono
for amounts, codes and keys. Both ship inside the app with Latin, Greek and
Cyrillic. Body text is 14px at weight 450 with -0.01em tracking; emphasis is
500, headings 600. Nothing is tracked wider than 0 except the uppercase
eyebrow.

| Role | Size / line | Weight | Where |
| --- | --- | --- | --- |
| Gate title | 28-40px / 1.1, -0.025em | 600 | The one heading on a gate screen |
| Gate intro | 15px / 1.5 | 450 | The line under the gate title |
| Detail heading | 22px / 1.25, -0.02em | 600 | A detail page's record name (`PageHeader` with breadcrumbs) |
| Dialog title | 16px, -0.015em | 600 | `FormDialogShell` |
| Page title | 15px / 20px, -0.015em | 600 | The top bar's h1 |
| Section and card title | 15px, -0.01em | 600 | `SectionHeader`, `CardTitle`; `FieldSection` is 13px |
| Body | 14px / 1.45 | 450 | Paragraphs, inputs |
| Control and label | 13px | 500 | Buttons, field labels, tabs, table cells and headers, sidebar links, breadcrumbs |
| Caption | 12px | 450-500 | Badges (11.5px), help text, sidebar group headings, tooltips |
| Figures | 12.5px mono, tabular | 400-500 | Amounts and codes in tables |

## Space, size and shape

- Spacing steps: 4, 8, 12, 16, 20, 24, 32, 40px. Inside a group 8-12px;
  between groups 16-24px; a card's padding is 16px, a dialog's 20px, the
  gate card's 24px; a page's sections are `--section-gap` (16px) apart.
- Controls are `--control-h` (32px; 40px on the gate, 44px under 1024px wide).
  Table cells are padded 6px by 12px. Sidebar links are 30px a pixel apart.
- **Hit areas**: 32px at least for any control (a 28px icon button and a
  16px checkbox reach it through an invisible `::before`); 40px for the
  primary action.
- Radii: 7px badges and chips (`rounded-sm`), 10px buttons, inputs and tabs
  (`rounded-md`), 12px cards and tables (`rounded-lg`), 14px dialogs and the
  gate's frame and card (`rounded-xl`). The "sharp corners" preference sets
  all four to 0.

### Layout

| Token | Value | Use |
| --- | --- | --- |
| `--topbar-h` | 48px | The top bar, the sidebar's head and the gate's logo bar |
| `--sidebar-w` | 240px | The sidebar, open |
| `--sidebar-rail-w` | 56px | The sidebar as an icon rail (80px on macOS, for the traffic lights) |
| `--content-max` | 1600px | A page's width limit; the page is centred beyond it |
| `--content-narrow` | 896px | A settings or step-by-step page (`width="narrow"`) |
| `--layout-pad` | 16-28px | The page's side padding, by window width |

The window is at least 960 by 600. From 1024px the sidebar is open or a rail
as the person chose; below 1024px (the dev web build) it is always the rail.
Content is fluid: metric tiles go 1, 2 then 4 across by the content's own
width (container queries, `korvin-metric-grid`), a table scrolls sideways
inside its frame with its actions pinned, and the top bar's title truncates
before its actions do. At 1920px the page stops growing at 1600px.

## Elevation

| Level | Shadow | Use |
| --- | --- | --- |
| Rest | none, or `shadow-xs` (1px, 5%) | Cards, tables, buttons, the current sidebar item: the hairline does the work |
| Raised | `shadow-md` | A card that must lift off a busy background; the tooltip |
| Floating | `shadow-lg` | Menus, popovers, date pickers |
| Modal | `shadow-xl` | Dialogs, the gate card |

Shadows are tinted blue-grey (`rgb(28 40 64 / …)`) at 4-18% in the light
theme and plain black in the dark one, where the lighter surface carries the
separation.

## Motion

| Token | Value | Use |
| --- | --- | --- |
| `--dur-instant` | 90ms | Press feedback; a floating layer leaving |
| `--dur-fast` | 150ms | Hover, a small state change, a popover arriving, a dialog leaving |
| `--dur-med` | 220ms | A dialog, an overlay or a page arriving |
| `--dur-slow` | 320ms | The sidebar folding |
| `--ease-out` (`--ease`) | `cubic-bezier(0.16, 1, 0.3, 1)` | What arrives |
| `--ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | What leaves |
| `--ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | What moves (the sidebar) |
| `--ease-spring` | `cubic-bezier(0.34, 1.4, 0.64, 1)` | The one overshoot |

Tailwind has them as `duration-instant|fast|med|slow` and
`ease-korvin|korvin-in|korvin-in-out|korvin-spring`.

The named transitions. Each is built into the primitive, so a module gets it
without asking:

| Transition | Class | Built into | What it does |
| --- | --- | --- | --- |
| Page | `.korvin-page-in` | `PageTransition` (`ServicePageShell`) | Fades in and rises 6px, 220ms |
| Popover, menu, select, tooltip | `.korvin-pop` | `PopoverContent`, `DropdownMenuContent`, `ContextMenuContent`, `SelectContent`, `TooltipContent` | Scales from 0.96 out of its trigger (Radix's transform origin), 150ms in, 90ms out |
| Dialog | `.korvin-dialog-pop` | `DialogContent`, `AlertDialogContent`, `ForceActionDialog` | Arrives from up to 36px toward what opened it, 220ms in, 150ms out |
| Overlay | `.korvin-overlay` | every modal's dim (`DIALOG_OVERLAY_CLASS`) | Fades, 220ms in, 150ms out |
| Row added | `.korvin-row-in` | `DataTable` (tables with `getRowId`) | An accent wash that drains in 1.2s |
| Row leaving | `tr[data-row-pending]` | `DataTable pendingRowIds` | Dims to 40% and stops taking clicks at once |
| Press | `active:scale-[0.97]` | `Button` | Gives under the pointer, 90ms |
| Toast | Sonner's own | `SonnerToaster` | Slides in from the top-right, stacks, fades out |
| Skeleton | `.korvin-skeleton` | `Skeleton` and the skeleton set | A slow sheen, 1.6s |
| Collapse in place | `CollapsibleRegion` | card details, the toolbar's search | Height and opacity, 200ms |
| Icon tilt | `.korvin-animated-icon` | `AnimatedIcon` | One tilt after 150ms of hover |

Rules: animate transform and opacity only; leave no transform on a settled
element (no permanent `transform-gpu` or `will-change`); what leaves gets
`pointer-events: none` so it never blocks a click; never write a duration or
a curve by hand. Under `prefers-reduced-motion: reduce` every animation and
transition is cut to nothing and skeletons stop their sheen.

## States

Every shared primitive has all of these, so a page never styles a state.

- **Hover**: a neutral fill (`--secondary`); the primary button darkens; a
  row tints.
- **Pressed**: a button scales to 0.97 within 90ms.
- **Focus-visible**: one ring for everything: a 2px cobalt outline, 2px off
  the element (`:focus-visible` in `index.css`). A text control draws the
  same cobalt as its edge plus a 3px halo (`.korvin-field-control`); an
  element in a clipped frame (a tab, a sortable header, a window button)
  draws the outline inside itself. Never add `focus-visible:outline-none`
  with a Tailwind ring: the ring utilities are switched off and the control
  would have no focus at all.
- **Selected**: the accent wash on a table row (`data-state="selected"`); a
  white raised chip for the current sidebar item (`aria-current="page"`); the
  neutral fill on a pressed toggle or an open menu's trigger.
- **Disabled**: 50% opacity, no pointer. A disabled option in an actions
  dialog stays visible with its reason.
- **Loading**: `Button loading` (a spinner in the icon's place, `aria-busy`,
  a second click ignored); `MetricTile loading`; `DataTable loading`
  (skeleton rows under the real header); `PageSkeleton` and `DetailSkeleton`
  for a page. A spinner is for an action in progress, never for a page or a
  list.
- **Invalid**: the control's edge turns red (`aria-invalid`) and the reason
  sits under it (`FieldError`), named by `aria-describedby`. A refused save
  is still a destructive toast.
- **Empty**: an icon tile, a title, one line and the action, with no frame of
  its own (`EmptyState`; `DataTableZeroState` for a list with no records).
- **No match**: the table's own line when filters hide every record.
- **Error**: `DataTable error` with Try again; `ServicePageShell
  showFatalError` when the page could not load at all; `StaleDataNotice`
  over a list whose refresh failed.

Icon-only buttons: `Button size="icon"` or `"icon-sm"` with an `aria-label`.
The label is also its tooltip (`TooltipLayer`, mounted once in `App`; any
element can carry `data-tip`). Shown after 450ms of hover or at once on
keyboard focus; gone on Escape, press, scroll and pointer-out.

## The shell

`Layout` (`src/components/Layout.tsx`) is mounted once above the routes.

```
┌──────────┬─────────────────────────────────────────────────────┐
│ ● ● ●  K │ ▢  Customers                    [Import] [+ Add] ─▢✕│  top bar, 48px: drags the window
│ [Search] ├─────────────────────────────────────────────────────┤
│ Dashboard│                                                     │
│ Sales    │   page (max 1600px, centred)                        │
│  Sales   │                                                     │
│  …       │                                                     │
│ Settings🔒│                                                     │
└──────────┴─────────────────────────────────────────────────────┘
```

- **Sidebar** (240px, or a rail). Head: the logo, in the window's drag
  region. Search (opens the command palette, Ctrl/Cmd+K). Then every module,
  grouped (`src/lib/navigation.ts`): Dashboard; Sales (Sales, Invoicing,
  Quotes, Customers, CRM, Register Closure); Stock (Products & Services,
  Inventory); Purchasing (Suppliers & Orders); Schedule (Calendar,
  Appointments); Workshop (Vehicles); Stays (Accommodation); Business
  (Reports, History, Working Personnel, Locations). A group's heading folds
  it (remembered on this computer); folded, it still shows the page you are
  on. Foot: Settings (theme, corners, language, business profile, report an
  issue, about) and Lock. The current page is `aria-current="page"`: a white
  raised chip with dark, semibold text. Up, Down, Home and End move between
  links. As a rail, each link shows its icon, is named by `aria-label` and
  has a tooltip. Holding the master key shows the number that jumps to each
  of the first ten modules, in sidebar order.
- **Top bar** (48px, sticky). The sidebar toggle; then the page's title (the
  page's one `h1`) or, on a detail page, its breadcrumbs; then the page's
  actions, primary last; then the window buttons where the OS draws none.
  A page never renders its own title bar: `PageHeader` (through
  `ServicePageShell`) hands the title over, and `useSetPageActions` the
  actions.
- **Page**. `ServicePageShell` lays out a refresh error, the metric tiles
  and the content, in that order, and shows the skeleton or the failed-load
  state instead when the page says so.

There is no Operations card page: `/operations` redirects to the dashboard.

### The window's title bar

The window has no native frame on any OS (`desktop/window-chrome.ts`). The
top bar, the sidebar's head and the gate's logo bar are `-webkit-app-region:
drag` (`.korvin-drag`); every control inside them, and every layer that can
open over them (dialogs, overlays, popovers, toasts, the tooltip), is
`no-drag`, or the OS would take its clicks for a drag. Double-clicking the bar
maximises as the OS does.

| | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Frame | `titleBarStyle: "hidden"` | `frame: false` | `frame: false` |
| Window buttons | The traffic lights, at 16,17 in the sidebar's head (the gate's logo bar when locked) | The top bar's own, far right: minimise, maximise or restore, close | As Windows |
| Room left for them | 84px before the logo; the rail is 80px wide; none in full screen | None | None |
| Menu | The system menu bar | The menu button before the window buttons: New Window, Open Business File…, Lock, Quit, with their shortcuts | As Windows |
| Close on hover | The OS's | Red (`#c42b1c`), white glyph | As Windows |

The top bar's buttons (`WindowControls`) are 46 by 48px, named, focusable,
and carry a tooltip; maximise becomes Restore while the window is maximised
or full screen. The menu button runs the application menu's own items
(`korvin:menu-command`), so the keyboard shortcuts and the button can never
drift apart. `KORVIN_WINDOW_CONTROLS=custom` draws the top bar's buttons on
macOS, which is how the tests and screenshots reach them there. Windows and
Linux are verified by reading and by that macOS run only: resizing from the
edges, Aero Snap by dragging and by Win+arrows, the menu's accelerators
without a menu bar and the red close hover still need a run on those
systems (`docs/packaging-spike.md`). Hovering maximise does not open
Windows 11's snap-layout flyout; that needs the OS's own button.

## The gate

Setup, unlock and restore share one layout (`GateFrame` in
`BusinessFileGate.tsx`): a dark window, the logo in a 48px bar that drags
the window and holds the window buttons, and a landscape photograph in a
14px-rounded frame. The **heading block** (the title, the page's `h1`, and
one line of intro under it) sits high on the photograph, starting about 9% of
the window's height down the frame. The **card** follows after a clear gap
(32-52px) and holds the steps and the form: `StepProgress`, the business
file's name, the fields, the action, and the quieter ways out under a
hairline. A shade (an even veil plus a darker pool behind the heading and
card) keeps the title and intro readable whatever the picture does there.
Longer explanation (the recovery key's warning) stays inside the card. The
frame is dark in both themes; the card follows the theme. The photographs are
`public/backgrounds/` (valley: setup, lake: unlock, coast: restore).

## Recipes

Stage 2 moves each module onto these. Customers is the reference: read
`pages/services/CustomerService.tsx`, `components/customers/CustomersTable.tsx`,
`components/customers/CustomerDialog.tsx` and
`pages/services/CustomerDetailPage.tsx` before starting a module.

### 1. List page

```tsx
useSetPageActions(<>…secondary buttons… <Button onClick={add}><AnimatedAddIcon />{t("Add Customer")}</Button></>);

<ServicePageShell
  title={t("Customers")}
  showInitialSkeleton={isPending}
  showFatalError={Boolean(error) && data === undefined}
  onRetry={() => void refetch()}
  metrics={<div className="korvin-metric-grid"><MetricTile … /></div>}
>
  {error && rows.length > 0 ? <StaleDataNotice /> : null}
  {data !== undefined && rows.length === 0
    ? <DataTableZeroState icon={<StaticModuleIcon module="customers" />} title=… description=… action=… />
    : <CustomersTable … />}
</ServicePageShell>
```

Checklist:

1. `ServicePageShell` gets `title` only: no `description`, no kicker, no
   accent. The title equals the sidebar label.
2. Page actions go to the top bar through `useSetPageActions`: outline
   buttons first, the one primary (cobalt) button last, each with an icon.
   Nothing in the page repeats them.
3. Metric tiles are optional, four at most, in `korvin-metric-grid`, with
   neutral icons. No tile if the number does not change what someone does.
4. No `SectionHeader` between the tiles and the table on a page with one
   list. A tabbed page keeps one per tab, and its label never restates the
   page or tab name.
5. The table is the `ui/data-table/` kit: `DataTableToolbar` as its child
   (search, faceted filters, Columns; a card view is a toggle in `trailing`),
   single-line rows, `getRowId`, actions pinned right as always-visible
   `DataTableIconActionButton`s (three at most; more go in an
   `ActionsDialog`), `onRowClick` to the detail page where one exists.
6. One home per state: loading is the shell's skeleton
   (`showInitialSkeleton`), a failed first load is `showFatalError` +
   `onRetry`, a failed refresh is `StaleDataNotice` over the old rows, an
   empty dataset is `DataTableZeroState` with the action that adds the first
   record, no match is the table's own line.
7. A delete marks its row pending (`pendingRowIds`) until the list is read
   again; a refusal clears it.
8. Bulk selection only if the module already has it.

### 2. Form dialog

```tsx
<Dialog open={open} onOpenChange={onClose}>
  <FormDialogShell title={editing ? t("Edit Customer") : t("Add Customer")} contentClassName="max-w-3xl">
    <form onSubmit={submit} noValidate>
      <FieldSection title={t("Basic Info")}>
        <Field>
          <FieldLabel htmlFor="fullName">{t("Full Name")} <span className="korvin-dialog-required">*</span></FieldLabel>
          <Input id="fullName" aria-required="true" aria-invalid={errors.fullName ? true : undefined}
                 aria-describedby={errors.fullName ? "fullName-error" : undefined} … />
          {errors.fullName && <FieldError id="fullName-error">{errors.fullName}</FieldError>}
        </Field>
      </FieldSection>
      <FieldSection title={t("Contact Details")}>…</FieldSection>
      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onClose}><X />{t("Cancel")}</Button>
        <Button type="submit" loading={saving}><Save />{t("Save")}</Button>
      </FormDialogFooter>
    </form>
  </FormDialogShell>
</Dialog>
```

Checklist:

1. One scrolling page of `FieldSection`s, never tabs. Replace every
   `TabbedFormShell` with sections in the same order; nothing is hidden
   behind a tab.
2. The title is the action ("Add Customer", "Edit Customer"). No icon, no
   module, no tinted badge beside it.
3. Fields: `Field` + `FieldLabel` + the control; two columns
   (`grid gap-4 md:grid-cols-2`) for short fields, full width for long ones.
   Required fields carry `korvin-dialog-required` and `aria-required`.
4. Validation is inline: on submit, set `aria-invalid` and put a `FieldError`
   under the field, named by `aria-describedby`; clear it as the person
   types; focus the first invalid field. A value that only looks wrong gets a
   `FieldWarning` and still saves. A refused save is a destructive toast.
5. `FormDialogFooter` is the last child of the form, a sibling after the
   sections (never inside a `space-y-*` wrapper). It is sticky and
   right-aligned: Cancel (`outline`), then the one primary button, each with
   its icon. The shell adds the `Esc` and `↵` hints and wires the keys.
6. A destructive action (Delete, Cancel order) is separated: at the footer's
   leading edge with `className="mr-auto"` and `variant="ghost"` in the
   danger colour, or in its own last section; it always confirms
   (`DeleteConfirmDialog`).
7. While saving, the primary button is `loading`; nothing else changes.
8. A dialog that only shows a record uses `allowDismiss`; one with a form
   does not.

### 3. Detail page

```tsx
<ServicePageShell
  breadcrumbs={<Breadcrumbs items={[{ label: t("Customers"), to: "/operations/customers" }, { label: customer.full_name }]} />}
  media={<ProfileAvatarButton … />}
  title={<span className="inline-flex flex-wrap items-center gap-2.5">{customer.full_name}<CustomerSegmentBadge … /></span>}
  description={<DetailFacts items={[{ label: t("Code"), value: customer.id }, { label: t("Type"), value: … }]} />}
  showInitialSkeleton={isPending}
  metrics={<div className="korvin-metric-grid">…</div>}
>
  <section>…a chart or a related list…</section>
  <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
    <Card><CardHeader><CardTitle>{t("Business details")}</CardTitle></CardHeader>
      <CardContent><FactList items={[…]} /></CardContent></Card>
  </section>
</ServicePageShell>
```

Checklist:

1. `breadcrumbs` is a `Breadcrumbs` of two levels: the module (a link) and
   the record. No "Operations" level. The top bar shows it; the record's
   heading stays in the page as the `h1`.
2. The heading: `media` (an avatar or icon tile), `title` (the name, plus
   one status badge at most), `description` as `DetailFacts` (five facts at
   most: code, type, a date).
3. Edit is the page's primary action in the top bar. Other actions are
   outline buttons before it.
4. `metrics`: four tiles at most, across the page.
5. Sections follow: related lists as tables (`DataTable hidePagination` for
   short ones) under a `PageSection` title, facts as `FactList` in a `Card`
   with a `CardTitle`, two cards across below a 1280px window and three from
   there, so a value (an email) is never cut in a 1024px window. No icon, watermark or tint per fact row.
6. Loading is `DetailSkeleton` (the default once `breadcrumbs` is passed); a
   missing record is `showFatalError` with a button back to the list.

### 4. Settings page

```tsx
<ServicePageShell title={t("Settings")} width="narrow">
  <SettingsStack>
    <SettingsSection title={t("Business profile")} description=… actions={<Button size="settings-action">…</Button>}>
      <SettingsPanel>
        <SettingsRow title={t("Company Name")} description=…><Input … /></SettingsRow>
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

## Anti-patterns the rollout removes

Found in the modules that have only inherited the system. Each is replaced
by the recipe named.

1. **Tabs inside a form dialog** (`TabbedFormShell`: purchase order,
   supplier, booking, catalog item, inventory item, vehicle, repair order,
   rental, sales listing, personnel). Fields behind a tab are forgotten.
   Use `FieldSection`s.
2. **The accent on every row** (Inventory's "Active" badge is cobalt on all
   rows). The accent is for the one status that matters; the common status
   is neutral (`secondary` or `outline`).
3. **A section label over the only list of a page** ("Stock list" under the
   Inventory tab named the same thing). Remove it; keep one per tab at most.
4. **Two-line table cells** (cost over sell price) and **more than three row
   actions** (Inventory has six). One line per row; extra actions go in an
   `ActionsDialog`.
5. **Hand-built breadcrumbs** that start at "Operations" (supplier and
   vehicle pages). Use `Breadcrumbs`, two levels.
6. **Decoration that is not information**: watermark icons, tinted icon
   tiles per fact row, `korvin-panel` and `korvin-dialog-surface` boxes
   inside cards, dashed "empty" boxes. Use `FactList`, `EmptyState` and
   plain sections.
7. **"Loading…" text and spinners for content** (`LoadingState`,
   `PurchaseHistory`). Use the skeleton set or `DataTable loading`.
8. **A hand-rolled busy button**
   (`{busy ? <Loader2 className="animate-spin" /> : <Save />}`). Use
   `Button loading`.
9. **Icon-only buttons named only by `title`**, or not at all. Give each an
   `aria-label`; the tooltip follows.
10. **Hand-built empty states** (an icon and two paragraphs in a div). Use
    `EmptyState` or `DataTableZeroState`.
11. **`focus-visible:outline-none` with a ring utility.** The control ends up
    with no focus indication. Remove both; the global outline applies.
12. **`transition-all`, `duration-200`/`300`/`500` and hand-written curves.**
    Use the duration and easing tokens, and name the properties.
13. **Legacy table controls** (`DataToolbar`, `TableFilters`, a hand-placed
    `SearchField` over a table). Use `DataTableToolbar` or `FilterToolbar`.
14. **Uppercase eyebrow text as a section title.** A section title is
    `SectionHeader`; the eyebrow is for a table group label only.
15. **A greeting or a sentence as the page title.** The title is the page's
    name; the dashboard's greeting is a section inside it.
16. **In-page buttons that repeat a top-bar action**, and page actions built
    as a row of same-weight buttons. One primary, the rest outline, all in
    the top bar.
17. **Status drawn with palette colours.** Use `Badge` variants and
    `ACTION_TONES`.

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
- Check a page at 1024, 1440 and 1920px wide.

## Don't

- Don't add a second accent, a module colour, a gradient fill or a
  decorative tint. Status colours are for status.
- Don't use a shadow to separate surfaces at rest, or a border heavier than 1px.
- Don't round a control more than 10px or a card more than 14px.
- Don't set body text at weight 400 or track it wider than 0.
- Don't put running text on a photograph: only the gate's title and its one
  line of intro, over the shade.
- Don't load a font, image or icon from the network: everything ships in the app.
- Don't mark anything over the title bar as draggable, and don't leave a
  layer that opens over it without `no-drag`.
