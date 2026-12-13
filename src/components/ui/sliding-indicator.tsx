import { forwardRef, useCallback, useLayoutEffect, useMemo, useState, type DependencyList, type RefObject } from "react";
import { motion, useReducedMotion } from "motion/react";

import { INDICATOR_SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * Where the current item sits in its container (offset box). `wrapped` says
 * the items do not all share one row: the first and last item start at
 * different heights (always true for a vertical list).
 */
export type ActiveBox = { left: number; top: number; width: number; height: number; opacity: number; wrapped: boolean };

const HIDDEN_BOX: ActiveBox = { left: 0, top: 0, width: 0, height: 0, opacity: 0, wrapped: false };

const sameBox = (a: ActiveBox, b: ActiveBox) =>
  a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height
  && a.opacity === b.opacity && a.wrapped === b.wrapped;

/**
 * THE measure for a sliding indicator (the tabs' line, the segmented
 * control's chip, a menu's highlight): the box of the item `active` selects inside `ref`,
 * measured again when an item's `attributes` change, the container or an
 * item (`items`) resizes, or `deps` change. Updates are batched to one per
 * frame; `deps` measure at once, before paint.
 */
export function useActiveBox(
  ref: RefObject<HTMLElement | null>,
  { active, items, attributes, deps = [] }: { active: string; items: string; attributes: string[]; deps?: DependencyList },
): ActiveBox {
  const [box, setBox] = useState<ActiveBox>(HIDDEN_BOX);

  const measure = useCallback(() => {
    const frame = ref.current;
    const item = frame?.querySelector<HTMLElement>(active);
    const all = frame?.querySelectorAll<HTMLElement>(items);
    const wrapped = !!all && all.length > 1 && all[0].offsetTop !== all[all.length - 1].offsetTop;
    const next = frame && item
      ? { left: item.offsetLeft, top: item.offsetTop, width: item.offsetWidth, height: item.offsetHeight, opacity: 1, wrapped }
      : HIDDEN_BOX;
    setBox((current) => (sameBox(current, next) ? current : next));
  }, [ref, active, items]);

  useLayoutEffect(measure, [measure, ...deps]);

  const watched = attributes.join(" ");
  useLayoutEffect(() => {
    const frame = ref.current;
    if (!frame) return undefined;
    let animationFrame = 0;
    const schedule = () => {
      cancelAnimationFrame(animationFrame);
      animationFrame = requestAnimationFrame(measure);
    };
    const mutations = typeof MutationObserver === "function" ? new MutationObserver(schedule) : null;
    mutations?.observe(frame, { subtree: true, childList: true, attributes: true, attributeFilter: watched.split(" ") });
    const resizes = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    resizes?.observe(frame);
    frame.querySelectorAll<HTMLElement>(items).forEach((item) => resizes?.observe(item));
    window.addEventListener("resize", schedule);
    return () => {
      mutations?.disconnect();
      resizes?.disconnect();
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(animationFrame);
    };
  }, [ref, items, watched, measure]);

  return box;
}

/**
 * The indicator itself: placed at `box` (or `box` reshaped by the caller),
 * behind the items. It springs only from one shown item to another: appearing
 * and hiding are instant, so it never flies in from the corner, and it jumps
 * for a person who asked for less motion.
 */
export const SlidingIndicator = forwardRef<
  HTMLSpanElement,
  { box: Pick<ActiveBox, "left" | "top" | "width" | "height" | "opacity">; className?: string }
>(function SlidingIndicator({ box, className }, ref) {
  const reducedMotion = useReducedMotion();
  // A stable target, so motion animates only when the measured box moves.
  const { left, top, width, height, opacity } = box;
  const target = useMemo(() => ({ left, top, width, height, opacity }), [left, top, width, height, opacity]);
  // Whether the move to `target` slides, decided once per target from the one before it.
  const [move, setMove] = useState({ target, slide: false });
  if (move.target !== target) setMove({ target, slide: move.target.opacity > 0 && opacity > 0 });
  return (
    <motion.span
      ref={ref}
      aria-hidden="true"
      className={cn("pointer-events-none absolute left-0 top-0 z-0", className)}
      initial={false}
      animate={target}
      transition={move.slide && !reducedMotion ? INDICATOR_SPRING : { duration: 0 }}
    />
  );
});
