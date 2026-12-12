// The theme switch as a circular reveal from the click point (View Transitions
// API). `data-theme-transition` on <html> holds back the elements' own colour
// transitions meanwhile, which would otherwise race the reveal.

import { prefersReducedMotion } from "@/lib/motion";

interface ThemeTransitionOptions {
  /** The click point (clientX, clientY) the reveal grows from. */
  x: number;
  y: number;
  /** Applies the theme to the DOM, synchronously. */
  applyTheme: () => void;
}

export function triggerThemeTransition({
  x,
  y,
  applyTheme,
}: ThemeTransitionOptions): void {
  if (
    prefersReducedMotion() ||
    !document.startViewTransition
  ) {
    applyTheme();
    return;
  }

  const maxRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  const root = document.documentElement;

  root.style.setProperty("--tt-x", `${x}px`);
  root.style.setProperty("--tt-y", `${y}px`);
  root.style.setProperty("--tt-r", `${maxRadius}px`);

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

  transition.finished.then(cleanup).catch(cleanup);
}
