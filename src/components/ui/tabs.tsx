import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { Count } from "@/components/ui/count";
import { NAV_ITEM_CLASS } from "@/components/ui/nav-item";
import { SlidingIndicator, useActiveBox } from "@/components/ui/sliding-indicator";
import { cn } from "@/lib/utils";

/* Two looks, picked by the root's `orientation`: a horizontal bar of text tabs
   over a sliding underline (a page's sections), or a vertical list of
   navigation rows beside the panels (Settings). */
const OrientationContext = React.createContext<"horizontal" | "vertical">("horizontal");

const Tabs = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Root>
>(({ orientation = "horizontal", ...props }, ref) => (
  <OrientationContext.Provider value={orientation}>
    <TabsPrimitive.Root ref={ref} orientation={orientation} {...props} />
  </OrientationContext.Provider>
));
Tabs.displayName = TabsPrimitive.Root.displayName;

/**
 * Opt-in `macroKeys` marks this list as a page-level tab bar for the keyboard
 * macro suite. The global handler in `Layout` activates the matching tab
 * by clicking its trigger. Dialog/nested tab bars
 * omit the prop and are never targeted (they also portal outside `<main>`).
 */
type TabsListProps = React.ComponentPropsWithoutRef<
  typeof TabsPrimitive.List
> & {
  macroKeys?: boolean;
};

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  TabsListProps
>(({ className, children, macroKeys, ...props }, ref) => {
  const vertical = React.useContext(OrientationContext) === "vertical";
  const listRef = React.useRef<React.ElementRef<typeof TabsPrimitive.List>>(null);
  const setListRef = React.useCallback(
    (node: React.ElementRef<typeof TabsPrimitive.List> | null) => {
      listRef.current = node;

      if (typeof ref === "function") {
        ref(node);
        return;
      }

      if (ref) {
        ref.current = node;
      }
    },
    [ref],
  );

  const box = useActiveBox(listRef, {
    active: '[role="tab"][data-state="active"]',
    items: '[role="tab"]',
    attributes: ["data-state"],
  });
  // The bar has wrapped onto rows when the list is taller than one tab row: the
  // indicator is then a pill filling the active cell (it points at a tab in any
  // row) instead of the 2px line along the active tab's bottom edge.
  const wrapped = box.opacity > 0 && box.frameHeight > box.height + 4;
  const indicator = wrapped
    ? { left: box.left + 4, top: box.top + 4, width: Math.max(box.width - 8, 0), height: Math.max(box.height - 8, 0), opacity: 1 }
    : { left: box.left, top: box.top + box.height - 2, width: box.width, height: 2, opacity: box.opacity };

  if (vertical) {
    return (
      <TabsPrimitive.List
        ref={setListRef}
        className={cn("flex flex-col gap-px", className)}
        data-macro-tabs={macroKeys ? "" : undefined}
        {...props}
      >
        {children}
      </TabsPrimitive.List>
    );
  }

  return (
    <TabsPrimitive.List
      ref={setListRef}
      className={cn(
        // Text tabs: each only as wide as its words, left-aligned on one hairline the current tab's line sits on.
        // The bar sits in from both sides by the cards' corner, so it lines up with their straight edges.
        "relative mx-[var(--radius-lg)] flex min-h-[var(--control-h)] flex-wrap items-stretch gap-x-6 rounded-none border-b border-border bg-transparent p-0",
        className,
      )}
      data-macro-tabs={macroKeys ? "" : undefined}
      {...props}
    >
      {children}

      {/* Behind the labels (z-10): an underline on one row, a pill (`rounded-md`, so it follows the radius theme) when the bar wraps. */}
      <SlidingIndicator
        box={indicator}
        className={wrapped ? "rounded-md bg-fill-selected" : "rounded-none bg-foreground"}
      />
    </TabsPrimitive.List>
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

/**
 * A tab: text only. Under the pointer its colour deepens and nothing else
 * changes (no fill, so the bar never reads as a row of cells); the current
 * one is in the heading colour over the list's sliding line. `count` prints
 * how many things the tab holds as a quiet number after its label. In a
 * vertical list a tab is a navigation row (NAV_ITEM_CLASS), its label cut
 * with an ellipsis.
 */
const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> & { count?: number | string }
>(({ className, children, count, ...props }, ref) => React.useContext(OrientationContext) === "vertical" ? (
  <TabsPrimitive.Trigger ref={ref} className={cn(NAV_ITEM_CLASS, "w-full flex-none", className)} {...props}>
    <span className="truncate">{children}</span>
  </TabsPrimitive.Trigger>
) : (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "relative z-10 inline-flex h-[calc(var(--control-h)+0.25rem)] min-w-0 flex-none items-center justify-center gap-1.5 whitespace-nowrap rounded-sm border-0 bg-transparent px-0 text-control font-medium leading-none text-muted-foreground shadow-none transition-colors duration-fast ease-kleaf hover:text-heading data-[state=active]:text-heading disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
      className,
    )}
    {...props}
  >
    {children}
    {count === undefined ? null : <Count>{count}</Count>}
  </TabsPrimitive.Trigger>
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

/**
 * A tab's panel: its blocks stacked 1rem apart under the bar (2rem apart beside
 * a vertical list). `keepMounted` keeps a hidden panel's state (an edit in
 * progress) while another tab is shown.
 */
const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  Omit<React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>, "forceMount"> & { keepMounted?: boolean }
>(({ className, keepMounted, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    forceMount={keepMounted || undefined}
    className={cn(
      React.useContext(OrientationContext) === "vertical" ? "min-w-0 space-y-8" : "mt-4 space-y-4",
      keepMounted && "data-[state=inactive]:hidden",
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
