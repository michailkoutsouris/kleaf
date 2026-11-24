import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { motion } from "motion/react";

import { cn } from "@/lib/utils";
import { useKeyboardMacro } from "@/context/KeyboardMacroContext";

const Tabs = TabsPrimitive.Root;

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
 * macro suite: while the master key is held it labels each tab with its QWERTY
 * shortcut letter (Q,W,E,…, left to right) and the global handler in `Layout`
 * activates the matching tab by clicking its trigger. Dialog/nested tab bars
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
  const listRef = React.useRef<React.ElementRef<typeof TabsPrimitive.List>>(null);
  // `tabLetters` is master-aware: Cmd/Ctrl masters skip Q/W (browser-reserved
  // combos), so the chips always show the letters that actually work.
  const { macroActive, tabLetters } = useKeyboardMacro();
  const macroOn = Boolean(macroKeys) && macroActive;

  // While active, stamp each direct trigger with its shortcut letter so CSS can
  // reveal the overlay chip. Done imperatively (React doesn't own these
  // attributes) and cleaned up when the hold ends. The trigger order here
  // matches the order the Layout switch handler indexes, so letters and actions
  // stay in sync.
  React.useEffect(() => {
    const list = listRef.current;
    if (!list || !macroOn) {
      return;
    }
    const triggers = Array.from(
      list.querySelectorAll<HTMLElement>(':scope > [role="tab"]'),
    );
    triggers.forEach((trigger, index) => {
      const letter = tabLetters[index];
      if (letter) {
        trigger.setAttribute("data-macro-key", letter);
      }
    });
    return () => {
      triggers.forEach((trigger) => trigger.removeAttribute("data-macro-key"));
    };
  }, [macroOn, tabLetters]);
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

  return (
    <TabsPrimitive.List
      ref={setListRef}
      className={cn(
        "relative flex min-h-[var(--control-h)] w-full items-stretch gap-0 rounded-none border-b border-border/80 bg-transparent p-0",
        className,
      )}
      data-macro-tabs={macroKeys ? "" : undefined}
      data-macro-active={macroOn ? "" : undefined}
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
            ? "rounded-md bg-secondary"
            : "rounded-none bg-primary",
        )}
        initial={false}
        animate={animateTarget}
        transition={{
          type: "spring",
          stiffness: 400,
          damping: 40,
        }}
      />
    </TabsPrimitive.List>
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "relative z-10 inline-flex h-[var(--control-h)] min-w-0 flex-1 items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap rounded-none border-0 bg-transparent px-3 py-2 text-[0.74rem] font-medium leading-none tracking-[0.01em] text-muted-foreground shadow-none ring-offset-background transition-[color,background-color] duration-fast ease-korvin hover:bg-transparent hover:text-foreground/90 data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-4 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
