import * as React from "react";

/** The axis a box scrolls along. */
export type ScrollAxis = "x" | "y";

/** Whether content is hidden before the box's start (left/top) and past its end (right/bottom). */
export type ScrollEdges = { start: boolean; end: boolean };

const NONE: ScrollEdges = { start: false, end: false };

// A pixel of slack, so sub-pixel layout never reads as content to scroll to.
const EDGE_THRESHOLD = 1;

function edgesOf(box: HTMLElement, axis: ScrollAxis): ScrollEdges {
  const [position, size, total] =
    axis === "x" ? [box.scrollLeft, box.clientWidth, box.scrollWidth] : [box.scrollTop, box.clientHeight, box.scrollHeight];
  if (total - size <= EDGE_THRESHOLD) return NONE;
  return { start: position > EDGE_THRESHOLD, end: position + size < total - EDGE_THRESHOLD };
}

/**
 * Is there more to scroll? The one answer for every scroller that shows it
 * (ScrollFades, the data table's pinned column, the dialog sidecar's arrows):
 * read on scroll, on a window resize and whenever the box or any child of it
 * changes size or a child comes or goes. `active` false (a closed dialog)
 * watches nothing.
 */
export function useScrollEdges(ref: React.RefObject<HTMLElement | null>, axis: ScrollAxis, active = true): ScrollEdges {
  const [edges, setEdges] = React.useState<ScrollEdges>(NONE);

  React.useEffect(() => {
    const box = ref.current;
    if (!active || !box) return;
    const update = () => {
      const next = edgesOf(box, axis);
      setEdges((current) => (current.start === next.start && current.end === next.end ? current : next));
    };
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    // The content grows when any child does or one is added, so every child is watched, again whenever they change.
    const observeChildren = () => {
      resizeObserver?.disconnect();
      resizeObserver?.observe(box);
      for (const child of Array.from(box.children)) resizeObserver?.observe(child);
      update();
    };
    const childObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver(observeChildren);
    observeChildren();
    childObserver?.observe(box, { childList: true });
    // Once more after the first layout, for content that settles a frame late.
    const frame = window.requestAnimationFrame(update);
    box.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.cancelAnimationFrame(frame);
      box.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      resizeObserver?.disconnect();
      childObserver?.disconnect();
    };
  }, [ref, axis, active]);

  return active ? edges : NONE;
}
