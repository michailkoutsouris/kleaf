/** The computer asks for less motion (the system setting); JS-driven motion then jumps to its end. */
export const prefersReducedMotion = () =>
  typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

/**
 * A motion token (`--dur-slow`) in milliseconds, read from the CSS so script
 * timing keeps step with the stylesheet. 0 where the token is not defined (a
 * test DOM): no motion.
 */
export function motionMs(token: `--dur-${string}`): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const ms = value.endsWith("ms") ? parseFloat(value) : value.endsWith("s") ? parseFloat(value) * 1000 : NaN;
  return Number.isFinite(ms) ? ms : 0;
}

/** The spring a sliding indicator (the tab underline, a segmented control's chip) moves on. */
export const INDICATOR_SPRING = { type: "spring", stiffness: 400, damping: 40 } as const;
