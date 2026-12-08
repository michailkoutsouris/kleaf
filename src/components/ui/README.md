# kleaf UI Primitives

This folder contains the reusable UI primitives used across kleaf.

## Foundation

- Typography: `Inter` for UI text and `JetBrains Mono` for numeric/tabular content (see `DESIGN.md`).
- Tokens: all colors, radii, shadows, and density values come from CSS variables in `src/index.css`.
- Theming: light/dark themes are handled with the `.dark` class on `html`.
- Density: one compact spacing scale on a 4px grid, set on `:root`.

## Core primitives

`DESIGN.md` is the reference (tokens, states, motion, the shell and the
recipes); `AGENTS.md`, "Shared UI primitives", lists each pattern's one home.

- Page: `page-header.tsx` (`PageHeader`, `Breadcrumbs`, `DetailFacts`, `FactList`), `section-header.tsx` (`SectionHeader`, `PageSection`), `settings-panel.tsx`, `steps.tsx`
- Inputs: `input.tsx`, `textarea.tsx`, `select.tsx`, `password-input.tsx`, `field.tsx`
- Actions: `button.tsx` (states, `loading`, tooltip), `dropdown-menu.tsx`, `command.tsx`
- Feedback: `toaster.tsx` (toasts, Sileo), `alert.tsx`, `skeleton.tsx`, `badge.tsx`, `state.tsx`, `tooltip-layer.tsx`
- Overlays: `dialog.tsx`, `form-dialog-shell.tsx`, `confirm-dialog.tsx`, `dialog-keys.ts`, `sheet.tsx`, `popover.tsx`, `tooltip.tsx`
- Data display: `table.tsx`, `data-table/`, `data-table-state.tsx`, `metric-tile.tsx` (+ `metric-charts.tsx`), `card.tsx`

## Usage notes

- Prefer these primitives over ad-hoc Tailwind blocks to keep UX consistent.
- Use `font-mono tabular-nums` for IDs, totals, quantities, and monetary columns.
- A page's title goes to the page head (the page panel's title row) through `PageHeader` (the page shell calls it); page-level actions through `useSetPageActions`.
- Every state (hover, pressed, focus, disabled, loading, invalid, selected, empty, error) lives in the primitive: never style one per page.
- Motion comes from the named classes and the `--dur-*` / `--ease-*` tokens: never a hand-written duration or curve.
- Labels and controls pair via `FieldLabel` and `kleaf-field-control`; group a long form with `FieldSection`.
- Use `SearchField` for searchable lists outside a table; it provides the shared search styling, `Esc` clear behavior, and integrates with global `/` search focus.

## Styling contract (authoritative)

1. `tokens` (`src/index.css`) define color, type, radius, spacing, and motion.
2. `primitives` (`src/components/ui/*`) consume tokens and expose stable variants.
3. `features/pages` compose primitives and only use utilities for layout and spacing.

## Canonical shared building blocks

- Typography: `typography.tsx` (`Text`: section title, body, muted). The in-between sizes are tokens: `text-micro`, `text-mini`, `text-control`, `text-figure`, `text-title`.
- Section headings: `section-header.tsx` (`SectionHeader` title/description/actions pattern).
- Empty states: `state.tsx` (`EmptyState`, `StaleDataNotice`); loading: `skeleton.tsx`.
- List tables: `data-table/` (TanStack kit — `DataTable`, `DataTableToolbar`, `DataTableColumnHeader`, faceted filters, pagination).

## Guardrails

- Prefer `cn()` over template-literal class strings for conditional styles.
- Avoid inline `style` props in feature code unless a chart/third-party API requires it.
- Prefer `Button` over native `<button>` in feature code for consistent interactions.
- New semantic visual patterns should be added as primitives or CVA variants, not page-local class bundles.

## Migration recipe (incremental, no rewrite)

1. Replace duplicated visual blocks with a primitive (`EmptyState`, `SectionHeader`, the `data-table/` kit, etc.).
2. Keep page-local classes for layout only (`grid`, `gap`, `mt`, `w-full`, responsive breakpoints).
3. Move repeated visual utility clusters into a variant in the primitive that owns the pattern.
4. Delete old ad-hoc class strings once all call sites have moved to the primitive.
