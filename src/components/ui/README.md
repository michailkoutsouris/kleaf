# LM Korvin UI Primitives

This folder contains the reusable UI primitives used across LM Korvin.

## Foundation

- Typography: `Geist` for UI text and `Geist Mono` for numeric/tabular content.
- Tokens: all colors, radii, shadows, and density values come from CSS variables in `src/index.css`.
- Theming: light/dark themes are handled with the `.dark` class on `html`.
- Density: the app runs with compact spacing tokens (`html[data-density="compact"]`).

## Core primitives

- Inputs: `input.tsx`, `textarea.tsx`, `select.tsx`, `password-input.tsx`
- Actions: `button.tsx`, `dropdown-menu.tsx`, `command.tsx`
- Feedback: `toast.tsx`, `alert.tsx`, `skeleton.tsx`, `badge.tsx`
- Overlays: `dialog.tsx`, `alert-dialog.tsx`, `sheet.tsx`, `drawer.tsx`, `popover.tsx`, `tooltip.tsx`
- Data display: `table.tsx`, `data-table.tsx`, `metric-tile.tsx`, `card.tsx`
- Forms: `form-field.tsx`, `label.tsx`, `checkbox.tsx`, `switch.tsx`, `tabs.tsx`

## Usage notes

- Prefer these primitives over ad-hoc Tailwind blocks to keep UX consistent.
- Use `font-mono tabular-nums` for IDs, totals, quantities, and monetary columns.
- Use `PageHeader` from `glass.tsx` to keep page title/action layouts consistent.
- For dialog internals, prefer semantic utility classes (`korvin-dialog-surface`, `korvin-dialog-empty`, `korvin-dialog-link`, `korvin-dialog-danger-action`) instead of per-dialog hardcoded color classes.
- For dialog date inputs, use `korvin-calendar-trigger`, `korvin-calendar-popover`, and `korvin-calendar-selector` so all pickers share the same Geist selector behavior.
- Tabs use the shared full-width animated underline rail by default; keep `TabsList` classes for layout only.
- Labels and controls now pair via `korvin-field-label` + `korvin-field-control` to render Geist-style integrated form fields across pages and dialogs.
- Use `korvin-icon-action`, `korvin-icon-action-accent`, and `korvin-icon-action-danger` for small table/list icon buttons instead of repeating ad-hoc color utility strings.
- Use `korvin-icon-chip` for compact icon containers in cards/toolbars rather than legacy `surface/glass` utility strings.
- Use `SearchField` for all searchable toolbars/lists; it provides native Geist search styling, `Esc` clear behavior, and integrates with global `/` search focus.

## Styling contract (authoritative)

1. `tokens` (`src/index.css`) define color, type, radius, spacing, and motion.
2. `primitives` (`src/components/ui/*`) consume tokens and expose stable variants.
3. `features/pages` compose primitives and only use utilities for layout and spacing.

## Canonical shared building blocks

- Typography: `typography.tsx` (`Text` variants for section titles, body, captions, metric values).
- Section headings: `section-header.tsx` (`SectionHeader` title/description/actions pattern).
- Empty/loading states: `state.tsx` (`EmptyState`, `LoadingState`).
- List tables: `data-table/` (TanStack kit — `DataTable`, `DataTableToolbar`, `DataTableColumnHeader`, faceted filters, pagination).

## Guardrails

- Prefer `cn()` over template-literal class strings for conditional styles.
- Avoid inline `style` props in feature code unless a chart/third-party API requires it.
- Prefer `Button` over native `<button>` in feature code for consistent Geist interactions.
- New semantic visual patterns should be added as primitives or CVA variants, not page-local class bundles.

## Migration recipe (incremental, no rewrite)

1. Replace duplicated visual blocks with a primitive (`EmptyState`, `SectionHeader`, the `data-table/` kit, etc.).
2. Keep page-local classes for layout only (`grid`, `gap`, `mt`, `w-full`, responsive breakpoints).
3. Move repeated visual utility clusters into a variant in the primitive that owns the pattern.
4. Delete old ad-hoc class strings once all call sites have moved to the primitive.
