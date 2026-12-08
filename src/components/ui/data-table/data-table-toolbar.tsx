import type { Column, Table } from "@tanstack/react-table";
import * as React from "react";

import { ColorDot } from "@/components/ui/color-dot";
import { GlideHighlight } from "@/components/ui/glide-highlight";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SearchField } from "@/components/ui/search-field";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { PlusCircleIcon, MagnifyingGlassIcon, SlidersHorizontalIcon, XIcon } from "@/components/ui/phosphor-icons";
import { useMacroLabel } from "@/context/KeyboardMacroContext";
import { HIDDEN_MARK, isDiscreet } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import type { DataTableOption } from "./types";

/* ── THE table toolbar ─────────────────────────────────────────────────
   ONE component owns the three list-table controls — search, filters and
   the column selector — so no page hand-rolls its own trio:

   • Search: a button that unfolds a full-width field ABOVE the control
     row (animated). It stays open while it holds a query. Driven by the
     first text-variant column, or by searchValue/onSearchChange when the
     search runs outside the column filters.
   • Filters: faceted popovers declared as column `meta`
     (variant select/multiSelect + options).
   • Columns: visibility toggles for hideable columns.

   Every dropdown here is MODAL — opening one freezes page scroll so the
   list can't drift under the popover while you pick values.

   Extra per-table controls go in `children` (before Columns). Lists are
   table-only: there is no card view or view toggle. Tables with neither
   search nor filters simply omit the toolbar.

   Non-table surfaces (kanban / timeline / calendar) get the SAME search
   and filter controls through `FilterToolbar` below — same pieces, plain
   props instead of a TanStack table. */

interface DataTableToolbarProps<TData> extends React.ComponentProps<"div"> {
  table: Table<TData>;
  /** Custom controls for filters not expressible as column metadata. */
  leading?: React.ReactNode;
  /** Controlled search value — for a search outside the column filters. */
  searchValue?: string;
  /** Controlled search change handler. */
  onSearchChange?: (value: string) => void;
  /** Placeholder for the controlled search. */
  searchPlaceholder?: string;
}

export function DataTableToolbar<TData>({
  table,
  leading,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  children,
  className,
  ...props
}: DataTableToolbarProps<TData>) {
  const isFiltered = table.getState().columnFilters.length > 0;

  const columns = React.useMemo(
    () => table.getAllColumns().filter((column) => column.getCanFilter()),
    [table],
  );

  const textColumn = React.useMemo(
    () => columns.find((column) => column.columnDef.meta?.variant === "text"),
    [columns],
  );

  const controlled = onSearchChange !== undefined;
  const hasSearch = controlled || Boolean(textColumn);
  const query = controlled
    ? (searchValue ?? "")
    : ((textColumn?.getFilterValue() as string) ?? "");
  const setQuery = React.useCallback(
    (value: string) => {
      if (controlled) onSearchChange?.(value);
      else textColumn?.setFilterValue(value);
    },
    [controlled, onSearchChange, textColumn],
  );
  const placeholder = controlled
    ? searchPlaceholder
    : (textColumn?.columnDef.meta?.placeholder ??
      textColumn?.columnDef.meta?.label);

  const search = useExpandableSearch({
    enabled: hasSearch,
    query,
    setQuery,
    placeholder,
  });

  return (
    <div data-table-toolbar="" className={cn("flex w-full flex-col gap-2 px-[var(--radius-lg)]", className)} {...props}>
      {search.fieldNode}
      {/* items-start: when the controls wrap onto multiple rows, the right
          cluster stays level with the first row instead of centering. */}
      <div
        role="toolbar"
        aria-orientation="horizontal"
        className="flex w-full flex-wrap items-start justify-between gap-2"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-2">
          {search.buttonNode}
          {leading}
          {columns.map((column) =>
            column === textColumn ? null : (
              <DataTableToolbarFilter key={column.id} column={column} />
            ),
          )}
          {isFiltered ? (
            <ClearAllButton onClick={() => table.resetColumnFilters()} />
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {children}
          <DataTableViewOptions table={table} />
        </div>
      </div>
    </div>
  );
}

/* ── Standalone toolbar (non-table surfaces) ───────────────────────────
   Same expandable search + faceted filter controls as the table toolbar,
   driven by plain state instead of a TanStack table — for kanban boards,
   timelines and calendars whose content is not a data-table. */

interface FilterToolbarProps extends React.ComponentProps<"div"> {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  /** Faceted filter groups. */
  filters?: FilterToolbarSection[];
  filterValues?: Record<string, string[]>;
  onFiltersChange?: (next: Record<string, string[]>) => void;
  /** Extra controls (e.g. a Display panel) rendered on the right. */
  trailing?: React.ReactNode;
  /** Muted count line rendered at the far right. */
  summary?: React.ReactNode;
}

export type FilterValues = Record<string, string[]>;

export interface FilterToolbarSection {
  key: string;
  title: string;
  options: DataTableOption[];
  /** "multi" (default, checkboxes) or "single" (pick one, closes). */
  mode?: "multi" | "single";
}

/* ── Faceted filter group (state-driven) ───────────────────────────────
   The faceted filters on their own, driven by plain state — for surfaces
   that keep the kit table but whose filters feed something other than a
   column (e.g. server query args). Drop it into a DataTableToolbar's
   `children`. */
export function FacetedFilters({
  filters,
  filterValues = {},
  onFiltersChange,
}: {
  filters: FilterToolbarSection[];
  filterValues?: Record<string, string[]>;
  onFiltersChange: (next: Record<string, string[]>) => void;
}) {
  const setSection = (key: string, values: string[]) =>
    onFiltersChange({ ...filterValues, [key]: values });

  return (
    <>
      {filters.map((section) => {
        const selected = filterValues[section.key] ?? [];
        const multiple = section.mode !== "single";
        return (
          <FacetedFilterControl
            key={section.key}
            title={section.title}
            options={section.options}
            selectedValues={selected}
            multiple={multiple}
            onToggle={(value) => {
              if (!multiple) {
                setSection(section.key, selected.includes(value) ? [] : [value]);
                return;
              }
              setSection(
                section.key,
                selected.includes(value)
                  ? selected.filter((v) => v !== value)
                  : [...selected, value],
              );
            }}
            onClear={() => setSection(section.key, [])}
          />
        );
      })}
    </>
  );
}

export function FilterToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  filters = [],
  filterValues = {},
  onFiltersChange,
  trailing,
  summary,
  children,
  className,
  ...props
}: FilterToolbarProps) {
  const search = useExpandableSearch({
    enabled: true,
    query: searchValue,
    setQuery: onSearchChange,
    placeholder: searchPlaceholder,
  });

  const activeCount = filters.reduce(
    (sum, section) => sum + (filterValues[section.key]?.length ?? 0),
    0,
  );

  const clearAll = () => {
    if (!onFiltersChange) return;
    const cleared: Record<string, string[]> = { ...filterValues };
    for (const section of filters) cleared[section.key] = [];
    onFiltersChange(cleared);
  };

  return (
    <div data-table-toolbar="" className={cn("flex w-full flex-col gap-2 px-[var(--radius-lg)]", className)} {...props}>
      {search.fieldNode}
      <div
        role="toolbar"
        aria-orientation="horizontal"
        className="flex w-full flex-wrap items-start justify-between gap-2"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-2">
          {search.buttonNode}
          {onFiltersChange ? (
            <FacetedFilters
              filters={filters}
              filterValues={filterValues}
              onFiltersChange={onFiltersChange}
            />
          ) : null}
          {activeCount > 0 ? <ClearAllButton onClick={clearAll} /> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {summary ? (
            <span className="whitespace-nowrap text-xs text-muted-foreground">
              {summary}
            </span>
          ) : null}
          {children}
          {trailing}
        </div>
      </div>
    </div>
  );
}

/* ── Expandable search (shared) ────────────────────────────────────────
   The animated full-width field (rendered above the control row) and its
   collapsed trigger button, sharing open/query state. The button carries
   [data-kleaf-search-trigger] so the master + / macro can open it. */

interface ExpandableSearchArgs {
  enabled: boolean;
  query: string;
  setQuery: (value: string) => void;
  placeholder?: string;
}

function useExpandableSearch({
  enabled,
  query,
  setQuery,
  placeholder,
}: ExpandableSearchArgs): {
  fieldNode: React.ReactNode;
  buttonNode: React.ReactNode;
} {
  const macroLabel = useMacroLabel();
  const [searchOpen, setSearchOpen] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  // A field holding a query never collapses — the active filter stays visible.
  const open = searchOpen || query.length > 0;

  React.useEffect(() => {
    if (searchOpen) inputRef.current?.focus();
  }, [searchOpen]);

  if (!enabled) return { fieldNode: null, buttonNode: null };

  const toggle = () => {
    if (open) {
      setQuery("");
      setSearchOpen(false);
    } else {
      setSearchOpen(true);
    }
  };

  const fieldNode = (
    <CollapsibleRegion open={open}>
      {/* pb-1 lives on the wrapper, not the field: padding on the field
          would shift its absolutely-centered icon. */}
      <div className="pb-1">
        <SearchField
          ref={inputRef}
          rootClassName="w-full"
          placeholder={placeholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onClear={() => {
            setQuery("");
            setSearchOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && query.length === 0) {
              event.preventDefault();
              setSearchOpen(false);
            }
          }}
          clearLabel={t("Clear search")}
        />
      </div>
    </CollapsibleRegion>
  );

  const buttonNode = (
    <Button
      variant="outline"
      className="gap-2"
      aria-expanded={open}
      aria-label={t("Search")}
      // master + / opens this when the field is collapsed.
      data-kleaf-search-trigger="true"
      onClick={toggle}
    >
      {open ? (
        <XIcon className="h-4 w-4" />
      ) : (
        <MagnifyingGlassIcon className="h-4 w-4" />
      )}
      <span className="hidden sm:inline">{t("Search")}</span>
      {/* While the master key is held: the shortcut that opens this (master + /). */}
      {macroLabel && !open ? (
        <kbd aria-hidden="true" className="kleaf-macro-key">
          {macroLabel("/")}
        </kbd>
      ) : null}
    </Button>
  );

  return { fieldNode, buttonNode };
}

function ClearAllButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      aria-label={t("Clear all")}
      variant="ghost"
      onClick={onClick}
      className="gap-1.5 text-muted-foreground hover:text-foreground"
    >
      <XIcon className="h-4 w-4" />
      {t("Clear all")}
    </Button>
  );
}

/* ── Display panel ─────────────────────────────────────────────────────
   Display options beside the Columns selector: a dropdown-looking
   panel holding arbitrary controls (density switches, sort pickers,
   sliders). Built on Popover, NOT DropdownMenu — a Radix menu swallows
   Tab and only roves between menu items, which makes interactive
   content inside it keyboard-unreachable. */

interface DataTableDisplayPanelProps {
  children: React.ReactNode;
  /** Panel width; defaults to a comfortable 18rem. */
  className?: string;
  label?: string;
  icon?: React.ComponentType<{ className?: string }>;
}

export function DataTableDisplayPanel({
  children,
  className,
  label,
  icon: Icon = SlidersHorizontalIcon,
}: DataTableDisplayPanelProps) {
  const text = label ?? t("Display");
  return (
    <Popover modal>
      <PopoverTrigger asChild>
        <Button variant="outline" className="gap-2" aria-label={text}>
          <Icon className="h-4 w-4" />
          <span className="hidden sm:inline">{text}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className={cn(
          "p-3",
          className,
        )}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/* ── Filters ───────────────────────────────────────────────────────────
   FacetedFilterControl is the presentation; the column adapter derives
   its props from a TanStack column, the standalone toolbar from state. */

function DataTableToolbarFilter<TData>({ column }: { column: Column<TData> }) {
  const meta = column.columnDef.meta;
  if (!meta?.variant) return null;
  if (meta.variant === "range") {
    // Discreet mode: a slider over amounts would give them away a step at a time.
    if (isDiscreet() && meta.rangeFormatter?.(0).includes(HIDDEN_MARK)) return null;
    return <RangeFilterControl column={column} />;
  }
  if (meta.variant !== "select" && meta.variant !== "multiSelect") return null;

  // Derived fresh each render — NOT memoized on [column]: the column ref is
  // stable, so a memo would freeze this at the initial value and every
  // filter toggle after the first would read a stale selection.
  const filterValue = column.getFilterValue();
  const selectedValues = Array.isArray(filterValue)
    ? (filterValue as string[])
    : [];
  const multiple = meta.variant === "multiSelect";
  const facets = column.getFacetedUniqueValues();

  return (
    <FacetedFilterControl
      title={meta.label ?? column.id}
      options={meta.options ?? []}
      selectedValues={selectedValues}
      multiple={multiple}
      getCount={(value) => facets?.get(value) ?? 0}
      onToggle={(value) => {
        if (!multiple) {
          column.setFilterValue(
            selectedValues.includes(value) ? undefined : [value],
          );
          return;
        }
        const next = selectedValues.includes(value)
          ? selectedValues.filter((v) => v !== value)
          : [...selectedValues, value];
        column.setFilterValue(next.length ? next : undefined);
      }}
      onClear={() => column.setFilterValue(undefined)}
    />
  );
}

/* Numeric range filter (the DiceUI `range` variant): the same dashed
   "add a filter" button as the faceted popovers, opening a dual-thumb
   slider over the column's faceted min/max. The filter value is the
   [min, max] tuple consumed by TanStack's built-in `inNumberRange`;
   tables using this variant must include getFacetedMinMaxValues(). */
function RangeFilterControl<TData>({ column }: { column: Column<TData> }) {
  const meta = column.columnDef.meta;
  const title = meta?.label ?? column.id;
  const formatValue = meta?.rangeFormatter ?? ((value: number) => String(value));
  const [open, setOpen] = React.useState(false);

  // Derived fresh each render (same reasoning as the faceted adapter above).
  const minMax = column.getFacetedMinMaxValues();
  const bounds: [number, number] = [
    Math.floor(Number(minMax?.[0] ?? 0)),
    Math.ceil(Number(minMax?.[1] ?? 0)),
  ];
  const filterValue = column.getFilterValue() as
    | [number | undefined, number | undefined]
    | undefined;
  const value: [number, number] = [
    filterValue?.[0] ?? bounds[0],
    filterValue?.[1] ?? bounds[1],
  ];
  const active = filterValue !== undefined;
  // Degenerate data (empty table or a single value) — nothing to slide.
  if (bounds[0] >= bounds[1]) return null;

  const clear = (event?: React.MouseEvent) => {
    event?.stopPropagation();
    column.setFilterValue(undefined);
  };

  return (
    // modal: opening the filter freezes page scroll behind it.
    <Popover open={open} onOpenChange={setOpen} modal>
      <div className="relative inline-flex">
        <PopoverTrigger asChild>
          <Button variant="outline" className="gap-2 border-dashed">
            {active ? (
              // Holds the place of the clear button drawn over it (FilterClearButton).
              <span aria-hidden="true" className="h-4 w-4 shrink-0" />
            ) : (
              <PlusCircleIcon className="h-4 w-4" />
            )}
            {title}
            {active ? (
              <>
                <Separator orientation="vertical" className="mx-0.5 h-4" />
                <Badge
                  variant="secondary"
                  icon={null}
                  className="rounded-sm px-1 font-mono font-normal tabular-nums"
                >
                  {formatValue(value[0])} — {formatValue(value[1])}
                </Badge>
              </>
            ) : null}
          </Button>
        </PopoverTrigger>
        {active ? <FilterClearButton label={`${t("Clear")} ${title}`} onClick={() => clear()} /> : null}
      </div>
      <PopoverContent
        align="start"
        className="p-3"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              {title}
            </span>
            <span className="font-mono text-xs tabular-nums text-foreground">
              {formatValue(value[0])} — {formatValue(value[1])}
            </span>
          </div>
          <Slider
            min={bounds[0]}
            max={bounds[1]}
            step={1}
            value={value}
            onValueChange={(next) => {
              const [low, high] = next as [number, number];
              // Back at the full span means "no filter" — keeps Clear all
              // and the button state honest.
              column.setFilterValue(
                low === bounds[0] && high === bounds[1]
                  ? undefined
                  : [low, high],
              );
            }}
          />
          {active ? (
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => clear()}
            >
              {t("Clear")}
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface FacetedFilterControlProps {
  title: string;
  options: DataTableOption[];
  selectedValues: string[];
  multiple?: boolean;
  getCount?: (value: string) => number;
  onToggle: (value: string) => void;
  onClear: () => void;
}

function FacetedFilterControl({
  title,
  options,
  selectedValues,
  multiple,
  getCount,
  onToggle,
  onClear,
}: FacetedFilterControlProps) {
  const [open, setOpen] = React.useState(false);
  // The row under the pointer or the keys, so the list highlights like every other menu.
  const [active, setActive] = React.useState<string | null>(null);
  const selected = React.useMemo(
    () => new Set(selectedValues),
    [selectedValues],
  );

  const handleSelect = (value: string) => {
    onToggle(value);
    if (!multiple) setOpen(false);
  };

  const handleReset = (event?: React.MouseEvent) => {
    event?.stopPropagation();
    onClear();
  };

  return (
    // modal: opening the filter freezes page scroll behind it.
    <Popover open={open} onOpenChange={setOpen} modal>
      <div className="relative inline-flex">
        <PopoverTrigger asChild>
          {/* Dashed border marks an "add a filter" affordance, distinct from
              the solid Search / Columns buttons. */}
          <Button variant="outline" className="gap-2 border-dashed">
            {selected.size > 0 ? (
              // Holds the place of the clear button drawn over it (FilterClearButton).
              <span aria-hidden="true" className="h-4 w-4 shrink-0" />
            ) : (
              <PlusCircleIcon className="h-4 w-4" />
            )}
            {title}
            {selected.size > 0 ? (
              <>
                <Separator orientation="vertical" className="mx-0.5 h-4" />
                <div className="hidden items-center gap-1 lg:flex">
                  {selected.size > 2 ? (
                    <Badge
                      variant="secondary"
                      icon={null}
                      className="rounded-sm px-1 font-normal"
                    >
                      {selected.size} {t("selected")}
                    </Badge>
                  ) : (
                    options
                      .filter((option) => selected.has(option.value))
                      .map((option) => (
                        <Badge
                          key={option.value}
                          variant="secondary"
                          icon={null}
                          className="rounded-sm px-1 font-normal"
                        >
                          {option.label}
                        </Badge>
                      ))
                  )}
                </div>
                <Badge
                  variant="secondary"
                  icon={null}
                  className="rounded-sm px-1 font-normal lg:hidden"
                >
                  {selected.size}
                </Badge>
              </>
            ) : null}
          </Button>
        </PopoverTrigger>
        {selected.size > 0 ? <FilterClearButton label={`${t("Clear")} ${title}`} onClick={() => handleReset()} /> : null}
      </div>
      {/* Universal dropdown surface — same as DropdownMenuContent. */}
      <PopoverContent
        align="start"
        className="max-h-[var(--radix-popover-content-available-height)] w-56 min-w-[10rem] overflow-y-auto p-1"
      >
        <div role="group" aria-label={title} className="kleaf-glide relative" onPointerLeave={() => setActive(null)}>
          <GlideHighlight />
          {options.map((option) => {
            const isSelected = selected.has(option.value);
            // Column filters count via faceted values; standalone options
            // may carry a precomputed count.
            const count = getCount?.(option.value) ?? option.count ?? 0;
            return (
              <div
                key={option.value}
                role="option"
                aria-selected={isSelected}
                // Chosen rows show their tick; the wash is only for the row under the pointer or the keys.
                data-checkable=""
                data-highlighted={active === option.value ? "" : undefined}
                tabIndex={0}
                onPointerMove={() => setActive(option.value)}
                onFocus={() => setActive(option.value)}
                onBlur={() => setActive((current) => (current === option.value ? null : current))}
                onClick={() => handleSelect(option.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    handleSelect(option.value);
                  }
                }}
                className="kleaf-option w-full text-left"
              >
                <Checkbox
                  checked={isSelected}
                  tabIndex={-1}
                  className="pointer-events-none shrink-0"
                />
                {option.color ? (
                  <ColorDot color={option.color} className="size-2.5" />
                ) : option.icon ? (
                  <option.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : null}
                <span className="truncate">{option.label}</span>
                {count > 0 ? (
                  <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">
                    {count}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Clears a faceted filter from its trigger: a button of its own drawn over the
 *  trigger's leading icon, so no control sits inside the trigger button. */
function FilterClearButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      onClick={onClick}
      className="absolute inset-y-0 left-0 flex w-10 items-center justify-center rounded-l-md text-foreground/70 transition-colors duration-fast ease-kleaf hover:text-foreground"
    >
      <XIcon className="h-4 w-4" />
    </button>
  );
}

/* ── Column selector ───────────────────────────────────────────────── */

function DataTableViewOptions<TData>({ table }: { table: Table<TData> }) {
  const columns = React.useMemo(
    () =>
      table
        .getAllColumns()
        .filter(
          (column) =>
            typeof column.accessorFn !== "undefined" && column.getCanHide(),
        ),
    [table],
  );

  if (columns.length === 0) return null;

  return (
    // modal (Radix default for menus): freezes page scroll while open.
    <DropdownMenu modal>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" aria-label={t("Columns")} className="gap-2">
          <SlidersHorizontalIcon className="h-4 w-4" />
          <span className="hidden sm:inline">{t("Columns")}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {columns.map((column) => (
          <DropdownMenuItem
            key={column.id}
            // Keep the menu open while toggling several columns.
            onSelect={(event) => {
              event.preventDefault();
              column.toggleVisibility(!column.getIsVisible());
            }}
          >
            <Checkbox
              checked={column.getIsVisible()}
              tabIndex={-1}
              className="pointer-events-none shrink-0"
            />
            <span className="truncate">
              {column.columnDef.meta?.label ?? column.id}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
