import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { motion, useReducedMotion } from "motion/react";

import { cn } from "@/lib/utils";

export type SegmentedControlItem<T extends string> = {
  value: T;
  label: string;
  content: ReactNode;
  disabled?: boolean;
};

type SegmentedControlProps<T extends string> = {
  value: T;
  onValueChange: (value: T) => void;
  items: Array<SegmentedControlItem<T>>;
  ariaLabel: string;
  className?: string;
  itemClassName?: string;
  square?: boolean;
};

type IndicatorGeometry = {
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: number;
};

const HIDDEN_INDICATOR: IndicatorGeometry = {
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  opacity: 0,
};

export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  items,
  ariaLabel,
  className,
  itemClassName,
  square = false,
}: SegmentedControlProps<T>) {
  const controlRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const [indicator, setIndicator] = useState(HIDDEN_INDICATOR);

  const updateIndicator = useCallback(() => {
    const control = controlRef.current;
    const selected = control?.querySelector<HTMLElement>(
      '[role="radio"][aria-checked="true"]',
    );
    if (!control || !selected) {
      setIndicator(HIDDEN_INDICATOR);
      return;
    }
    const next = {
      left: selected.offsetLeft,
      top: selected.offsetTop,
      width: selected.offsetWidth,
      height: selected.offsetHeight,
      opacity: 1,
    };
    setIndicator((current) =>
      current.left === next.left &&
      current.top === next.top &&
      current.width === next.width &&
      current.height === next.height &&
      current.opacity === next.opacity
        ? current
        : next,
    );
  }, []);

  useLayoutEffect(() => {
    updateIndicator();
  }, [items.length, updateIndicator, value]);

  useEffect(() => {
    const control = controlRef.current;
    if (!control) return undefined;
    let animationFrame = 0;
    const scheduleUpdate = () => {
      cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(updateIndicator);
    };
    const resizeObserver =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(scheduleUpdate)
        : null;
    resizeObserver?.observe(control);
    control
      .querySelectorAll<HTMLElement>('[role="radio"]')
      .forEach((item) => resizeObserver?.observe(item));
    window.addEventListener("resize", scheduleUpdate);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", scheduleUpdate);
      cancelAnimationFrame(animationFrame);
    };
  }, [items.length, updateIndicator]);

  const indicatorTarget = useMemo(() => ({ ...indicator }), [indicator]);

  return (
    <div
      ref={controlRef}
      className={cn(
        // A solid track and an edged indicator, so the choice reads on a white dialog
        // as well as on the canvas: unselected labels 4.5:1, the indicator's edge 3:1.
        "relative inline-flex items-center gap-0.5 rounded-lg bg-secondary p-0.5",
        square && "h-[var(--control-h)]",
        className,
      )}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      <motion.span
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 z-0 rounded-md border border-muted-foreground bg-card shadow-xs"
        initial={false}
        animate={indicatorTarget}
        transition={
          reducedMotion
            ? { duration: 0 }
            : { type: "spring", stiffness: 400, damping: 40 }
        }
      />
      {items.map((item) => {
        const selected = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={item.label}
            title={item.label}
            disabled={item.disabled}
            onClick={() => onValueChange(item.value)}
            className={cn(
              "relative z-10 flex items-center justify-center rounded-md text-xs font-medium transition-colors",
              square
                ? "h-[calc(var(--control-h)-0.375rem)] w-[calc(var(--control-h)-0.375rem)] p-0"
                : "h-9 px-3",
              selected
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
              "disabled:cursor-not-allowed disabled:opacity-50",
              itemClassName,
            )}
          >
            {item.content}
          </button>
        );
      })}
    </div>
  );
}
