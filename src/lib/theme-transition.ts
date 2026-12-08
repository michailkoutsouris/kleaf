/**
 * Animated theme transition using the View Transitions API.
 *
 * Performs a circular clip-path reveal originating from the click point.
 * During the transition, a `data-theme-transition` attribute is set on
 * `<html>` to suppress per-element CSS color transitions that would
 * otherwise race against the coordinated reveal.
 *
 * Falls back to an instant switch for unsupported browsers or when the
 * user prefers reduced motion.
 */

import { prefersReducedMotion } from "@/lib/motion";

interface ThemeTransitionOptions {
  /** X coordinate (clientX) the reveal originates from */
  x: number;
  /** Y coordinate (clientY) the reveal originates from */
  y: number;
  /** Synchronous callback that applies the DOM theme change */
  applyTheme: () => void;
}

export function triggerThemeTransition({
  x,
  y,
  applyTheme,
}: ThemeTransitionOptions): void {
  // Instant switch when reduced-motion is preferred or API is unavailable
  if (
    prefersReducedMotion() ||
    !document.startViewTransition
  ) {
    applyTheme();
    return;
  }

  // Largest distance from origin to any viewport corner = circle radius needed
  const maxRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  const root = document.documentElement;

  // Set CSS custom properties that the @keyframes animation reads
  root.style.setProperty("--tt-x", `${x}px`);
  root.style.setProperty("--tt-y", `${y}px`);
  root.style.setProperty("--tt-r", `${maxRadius}px`);

  // Suppress per-element color transitions so they don't race the reveal
  root.dataset.themeTransition = "";

  const transition = document.startViewTransition(() => {
    applyTheme();
  });

  const cleanup = () => {
    delete root.dataset.themeTransition;
    root.style.removeProperty("--tt-x");
    root.style.removeProperty("--tt-y");
    root.style.removeProperty("--tt-r");
  };

  // Clean up when the transition finishes
  transition.finished.then(cleanup).catch(cleanup);
}
