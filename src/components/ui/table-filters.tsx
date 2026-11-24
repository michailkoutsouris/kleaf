import * as React from "react";
import { ListFilter, X } from "@/components/ui/phosphor-icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useContainedWheelScroll } from "@/hooks/use-contained-wheel-scroll";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

/* ─── Types ─────────────────────────────────────────────────────────── */

interface FilterOption {
  value: string;
  label: string;
  color?: string;
  meta?: React.ReactNode;
}

export interface FilterSection {
  /** Unique key for this filter group, e.g. "status", "category". */
  key: string;
  /** Human-readable title shown in the popover (should be t()-wrapped by the consumer). */
  title: string;
  /** Available options. */
  options: FilterOption[];
  /** Selection mode: "multi" (checkboxes, default) or "single" (radio buttons). */
  mode?: "multi" | "single";
  /** Disable all controls in this section while keeping the values visible. */
  disabled?: boolean;
}

export type FilterValues = Record<string, string[]>;

interface TableFiltersProps {
  /** Filter group definitions. */
  sections: FilterSection[];
  /** Currently selected values per section key. */
  value: FilterValues;
  /** Called whenever any selection changes. */
  onChange: (next: FilterValues) => void;
  /** Optional className on the trigger button. */
  className?: string;
  /** Popover content width override (default "320px"). */
  popoverWidth?: string;
  /** Optional custom content rendered within the filter popover. */
  extraContent?: React.ReactNode;
  /** Optional persistent content rendered below the header and above the scrollable filters. */
  topContent?: React.ReactNode;
  /** Hide per-section clear controls when one global clear action is enough. */
  showSectionClear?: boolean;
}

/* ─── Helpers ───────────────────────────────────────────────────────── */

function countActive(value: FilterValues): number {
  return Object.values(value).reduce((n, arr) => n + arr.length, 0);
}

/* ─── Component ─────────────────────────────────────────────────────── */

const TableFilters = ({
  sections,
  value,
  onChange,
  className,
  popoverWidth = "320px",
  extraContent,
  topContent,
  showSectionClear = true,
}: TableFiltersProps) => {
  const activeCount = countActive(value);
  const [open, setOpen] = React.useState(false);
  const { scrollRef: scrollAreaRef, handleWheel: handleScrollAreaWheel } =
    useContainedWheelScroll<HTMLDivElement>();

  const toggle = (
    sectionKey: string,
    optionValue: string,
    mode: "multi" | "single" = "multi",
  ) => {
    const section = sections.find((item) => item.key === sectionKey);
    if (section?.disabled) {
      return;
    }

    const current = value[sectionKey] ?? [];
    if (mode === "single") {
      // Radio: toggle off if already selected, otherwise select just this one
      const next = current.includes(optionValue) ? [] : [optionValue];
      onChange({ ...value, [sectionKey]: next });
    } else {
      const next = current.includes(optionValue)
        ? current.filter((v) => v !== optionValue)
        : [...current, optionValue];
      onChange({ ...value, [sectionKey]: next });
    }
  };

  const clearSection = (sectionKey: string) => {
    onChange({ ...value, [sectionKey]: [] });
  };

  const clearAll = () => {
    const empty: FilterValues = {};
    for (const s of sections) empty[s.key] = [];
    onChange(empty);
  };

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="default"
          className={cn(
            "gap-2 font-normal max-sm:h-[var(--control-h)] max-sm:w-[var(--control-h)] max-sm:min-w-[var(--control-h)] max-sm:px-0 max-sm:gap-0",
            activeCount > 0 && "border-primary/50",
            className,
          )}
        >
          <ListFilter className="h-4 w-4 shrink-0" />
          <span className="hidden sm:inline">{t("Filters")}</span>
          {activeCount > 0 && (
            <Badge
              variant="default"
              icon={null}
              className="ml-0.5 hidden px-1.5 py-0 text-[0.6rem] leading-4 sm:inline-flex"
            >
              {activeCount}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        className="flex max-w-[calc(100vw-1rem)] flex-col p-0"
        style={{
          width: popoverWidth,
          maxWidth: "calc(100vw - 1rem)",
          maxHeight: "var(--radix-popover-content-available-height, 75vh)",
        }}
      >
        {/* ── Header ── */}
        <div className="flex shrink-0 items-center justify-between px-3 py-2.5">
          <span className="text-sm font-medium">{t("Filters")}</span>
          {activeCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={clearAll}
            >
              {t("Clear all")}
            </Button>
          )}
        </div>

        <Separator className="shrink-0" />

        {topContent ? (
          <>
            <div className="shrink-0 px-3 py-3">{topContent}</div>
            <Separator className="shrink-0" />
          </>
        ) : null}

        {/* ── Sections (scrollable) ── */}
        <div
          ref={scrollAreaRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          onWheelCapture={handleScrollAreaWheel}
        >
          {sections.map((section, idx) => {
            const selected = value[section.key] ?? [];
            const sectionCount = selected.length;
            const sectionDisabled = section.disabled === true;

            return (
              <React.Fragment key={section.key}>
                {idx > 0 && <Separator className="my-0" />}

                {/* Section header */}
                <div className="flex items-center justify-between px-3 pt-2 pb-1">
                  <span className="text-xs font-medium tracking-wide text-muted-foreground">
                    {section.title}
                    {sectionCount > 0 && (
                      <span className="ml-1.5 text-primary">
                        ({sectionCount})
                      </span>
                    )}
                  </span>
                  {showSectionClear && sectionCount > 0 && (
                    <button
                      type="button"
                      className="inline-flex items-center text-[0.65rem] text-muted-foreground hover:text-foreground transition-colors duration-fast"
                      onClick={() => clearSection(section.key)}
                    >
                      <X className="mr-0.5 h-3 w-3" />
                      {t("Clear")}
                    </button>
                  )}
                </div>

                {/* Options */}
                <div className="px-1 pb-1">
                  {section.mode === "single" ? (
                    <RadioGroup
                      value={selected[0] ?? ""}
                      onValueChange={(v) => toggle(section.key, v, "single")}
                      className="gap-0"
                    >
                      {section.options.map((opt) => {
                        const isChecked = selected.includes(opt.value);
                        return (
                          <label
                            key={opt.value}
                            className={cn(
                              "flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors duration-fast",
                              "hover:bg-secondary/60",
                              isChecked && "text-foreground",
                              !isChecked && "text-muted-foreground",
                              sectionDisabled &&
                                "cursor-not-allowed opacity-60 hover:bg-transparent",
                            )}
                          >
                            <RadioGroupItem
                              value={opt.value}
                              disabled={sectionDisabled}
                            />
                            {opt.color ? (
                              <span
                                aria-hidden="true"
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: opt.color }}
                              />
                            ) : null}
                            <span className="min-w-0 flex-1 truncate leading-snug">
                              {opt.label}
                            </span>
                            {opt.meta ? (
                              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                                {opt.meta}
                              </span>
                            ) : null}
                          </label>
                        );
                      })}
                    </RadioGroup>
                  ) : (
                    section.options.map((opt) => {
                      const isChecked = selected.includes(opt.value);
                      return (
                        <label
                          key={opt.value}
                          className={cn(
                            "flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors duration-fast",
                            "hover:bg-secondary/60",
                            isChecked && "text-foreground",
                            !isChecked && "text-muted-foreground",
                            sectionDisabled &&
                              "cursor-not-allowed opacity-60 hover:bg-transparent",
                          )}
                        >
                          <Checkbox
                            checked={isChecked}
                            disabled={sectionDisabled}
                            onCheckedChange={() =>
                              toggle(section.key, opt.value)
                            }
                            aria-label={opt.label}
                          />
                          {opt.color ? (
                            <span
                              aria-hidden="true"
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: opt.color }}
                            />
                          ) : null}
                          <span className="min-w-0 flex-1 truncate leading-snug">
                            {opt.label}
                          </span>
                          {opt.meta ? (
                            <span className="shrink-0 font-mono text-xs text-muted-foreground">
                              {opt.meta}
                            </span>
                          ) : null}
                        </label>
                      );
                    })
                  )}
                </div>
              </React.Fragment>
            );
          })}

          {extraContent ? (
            <>
              {sections.length > 0 ? <Separator className="my-0" /> : null}
              <div className="px-1 pb-1">{extraContent}</div>
            </>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
};

TableFilters.displayName = "TableFilters";

export { TableFilters };
