import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { Count } from "@/components/ui/count";
import { NAV_ITEM_CLASS } from "@/components/ui/nav-item";
import { SlidingIndicator, useActiveBox } from "@/components/ui/sliding-indicator";
import { registerTabBar } from "@/lib/keyboard-macros";
import { cn } from "@/lib/utils";

/* Two looks, picked by the root's `orientation`: a horizontal bar of text tabs
   over a sliding underline (a page's sections), or a vertical list of
   navigation rows beside the panels (Settings). `select` picks a tab the way
   a click does, for the keyboard layer. */
const TabsContext = React.createContext<{ orientation: "horizontal" | "vertical"; select: (value: string) => void }>({
  orientation: "horizontal",
  select: () => {},
});

const Tabs = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Root>
>(({ orientation = "horizontal", value, defaultValue, onValueChange, ...props }, ref) => {
  // Holds the value itself when the page does not, so a shortcut can change it too.
  const [own, setOwn] = React.useState(defaultValue ?? "");
  const select = React.useCallback(
    (next: string) => {
      if (value === undefined) setOwn(next);
      onValueChange?.(next);
    },
    [value, onValueChange],
  );
  const context = React.useMemo(() => ({ orientation, select }), [orientation, select]);
  return (
    <TabsContext.Provider value={context}>
      <TabsPrimitive.Root ref={ref} orientation={orientation} value={value ?? own} onValueChange={select} {...props} />
    </TabsContext.Provider>
  );
});
Tabs.displayName = TabsPrimitive.Root.displayName;

/**
 * Opt-in `macroKeys` registers this list as the page's tab bar with the
 * keyboard layer (lib/keyboard-macros.ts): master + a letter of the top row
 * picks its tab. Dialog and nested tab bars omit it.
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
  const { orientation, select } = React.useContext(TabsContext);
  const vertical = orientation === "vertical";
  const listRef = React.useRef<React.ElementRef<typeof TabsPrimitive.List> | null>(null);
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

  // The tabs as the page wrote them, left to right, for the keyboard layer.
  const tabs = React.Children.toArray(children).flatMap((child) =>
    React.isValidElement<{ value?: string; disabled?: boolean }>(child) && typeof child.props.value === "string"
      ? [{ value: child.props.value, disabled: Boolean(child.props.disabled) }]
      : [],
  );
  const tabsRef = React.useRef(tabs);
  tabsRef.current = tabs;
  React.useEffect(() => {
    if (!macroKeys) return;
    return registerTabBar({
      element: () => listRef.current,
      select: (index) => {
        const tab = tabsRef.current[index];
        if (!tab || tab.disabled) return false;
        select(tab.value);
        return true;
      },
    });
  }, [macroKeys, select]);

  const box = useActiveBox(listRef, {
    active: '[role="tab"][data-state="active"]',
    items: '[role="tab"]',
    attributes: ["data-state"],
  });
  // Once the tabs wrap onto more than one row the indicator is a pill filling
  // the active cell (it points at a tab in any row) instead of the 2px line
  // along the active tab's bottom edge.
  const wrapped = box.opacity > 0 && box.wrapped;
  const indicator = wrapped
    ? { left: box.left + 4, top: box.top + 4, width: Math.max(box.width - 8, 0), height: Math.max(box.height - 8, 0), opacity: 1 }
    : { left: box.left, top: box.top + box.height - 2, width: box.width, height: 2, opacity: box.opacity };

  if (vertical) {
    return (
      <TabsPrimitive.List
        ref={setListRef}
        className={cn("flex flex-col gap-px", className)}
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
>(({ className, children, count, ...props }, ref) => React.useContext(TabsContext).orientation === "vertical" ? (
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
      React.useContext(TabsContext).orientation === "vertical" ? "min-w-0 space-y-8" : "mt-4 space-y-4",
      keepMounted && "data-[state=inactive]:hidden",
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
