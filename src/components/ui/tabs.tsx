import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { motion } from "motion/react";

import { NAV_ITEM_CLASS } from "@/components/ui/nav-item";
import { INDICATOR_SPRING } from "@/lib/motion";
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

// The moving indicator behind the active tab. The geometry fields double as the
// motion `animate` target (CSS `left`/`top`/`width`/`height`/`opacity`); motion
// only re-animates reliably when handed a stable object, so a memoized subset is
// what's passed to `<motion.div animate>`. `wrapped` drives the shape/colour via
// className (single-row underline vs. a rounded pill) — the pill's corner radius
// is the universal `rounded-md` (`var(--radius-md)`), which follows the app's
// sharp/rounded border-radius theme rather than a hardcoded value.
type IndicatorStyle = {
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: number;
  wrapped: boolean;
};
const HIDDEN_INDICATOR_STYLE: IndicatorStyle = {
  left: 0,
  top: 0,
  width: 0,
  height: 2,
  opacity: 0,
  wrapped: false,
};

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
  const [indicatorStyle, setIndicatorStyle] = React.useState<IndicatorStyle>(
    HIDDEN_INDICATOR_STYLE,
  );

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

  const updateUnderline = React.useCallback(() => {
    const list = listRef.current;

    if (!list) {
      return;
    }

    const activeTab = list.querySelector<HTMLElement>(
      '[role="tab"][data-state="active"]',
    );

    if (!activeTab) {
      setIndicatorStyle((current) =>
        current.opacity === 0 ? current : HIDDEN_INDICATOR_STYLE,
      );
      return;
    }

    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = activeTab;
    // The bar has wrapped onto multiple rows when the list is taller than one tab
    // row — the cue to render a pill (which points at the active tab in any row)
    // instead of the single-row underline.
    const wrapped = list.offsetHeight > offsetHeight + 4;

    const nextStyle: IndicatorStyle = wrapped
      ? {
          // Inset pill filling the active cell (corners via `rounded-md`).
          left: offsetLeft + 4,
          top: offsetTop + 4,
          width: Math.max(offsetWidth - 8, 0),
          height: Math.max(offsetHeight - 8, 0),
          opacity: 1,
          wrapped: true,
        }
      : {
          // 2px underline along the active tab's own bottom edge.
          left: offsetLeft,
          top: offsetTop + offsetHeight - 2,
          width: offsetWidth,
          height: 2,
          opacity: 1,
          wrapped: false,
        };

    setIndicatorStyle((current) =>
      current.left === nextStyle.left &&
      current.top === nextStyle.top &&
      current.width === nextStyle.width &&
      current.height === nextStyle.height &&
      current.opacity === nextStyle.opacity &&
      current.wrapped === nextStyle.wrapped
        ? current
        : nextStyle,
    );
  }, []);

  React.useLayoutEffect(() => {
    updateUnderline();
  });

  React.useEffect(() => {
    const list = listRef.current;

    if (!list) {
      return undefined;
    }

    let animationFrame = 0;

    const scheduleUnderlineUpdate = () => {
      cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(updateUnderline);
    };

    scheduleUnderlineUpdate();

    const mutationObserver =
      typeof MutationObserver === "function"
        ? new MutationObserver(scheduleUnderlineUpdate)
        : null;
    mutationObserver?.observe(list, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });

    const resizeObserver =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(scheduleUnderlineUpdate)
        : null;
    resizeObserver?.observe(list);
    list.querySelectorAll<HTMLElement>('[role="tab"]').forEach((tab) => {
      resizeObserver?.observe(tab);
    });

    window.addEventListener("resize", scheduleUnderlineUpdate);

    return () => {
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener("resize", scheduleUnderlineUpdate);
      cancelAnimationFrame(animationFrame);
    };
  }, [updateUnderline]);

  // A stable object (only changes when the measured position does) so motion
  // re-animates reliably; the `wrapped` flag drives the className, not motion.
  const animateTarget = React.useMemo(
    () => ({
      left: indicatorStyle.left,
      top: indicatorStyle.top,
      width: indicatorStyle.width,
      height: indicatorStyle.height,
      opacity: indicatorStyle.opacity,
    }),
    [indicatorStyle],
  );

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

      <motion.div
        aria-hidden="true"
        // z-0 keeps the indicator BEHIND the tab labels (z-10). Shape follows the
        // layout: an accent underline for single-row bars; a subtle filled pill
        // behind the active cell when the bar wraps. The pill's corners use the
        // universal `rounded-md` so they track the app's sharp/rounded theme.
        className={cn(
          "pointer-events-none absolute left-0 top-0 z-0",
          indicatorStyle.wrapped
            ? "rounded-md bg-fill-selected"
            : "rounded-none bg-foreground",
        )}
        initial={false}
        animate={animateTarget}
        transition={INDICATOR_SPRING}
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
    {count === undefined ? null : <span className="text-xs font-normal tabular-nums text-subtle">{count}</span>}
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
