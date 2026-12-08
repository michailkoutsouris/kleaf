import * as React from "react";

import { cn } from "@/lib/utils";

type VerticalScrollFadesProps = {
  children: React.ReactNode;
  className?: string;
  viewportClassName?: string;
  surface?: "background" | "card";
};

type VerticalScrollEdges = {
  top: boolean;
  bottom: boolean;
};

const EDGE_THRESHOLD = 1;

const FADE_SURFACE_CLASSES = {
  background: "via-background/70 from-background",
  card: "via-card/70 from-card",
} as const;

function VerticalScrollFades({
  children,
  className,
  viewportClassName,
  surface = "background",
}: VerticalScrollFadesProps) {
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState<VerticalScrollEdges>({
    top: false,
    bottom: false,
  });

  const updateEdges = React.useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const hasOverflow =
      viewport.scrollHeight - viewport.clientHeight > EDGE_THRESHOLD;
    const nextEdges = hasOverflow
      ? {
          top: viewport.scrollTop > EDGE_THRESHOLD,
          bottom:
            viewport.scrollTop + viewport.clientHeight <
            viewport.scrollHeight - EDGE_THRESHOLD,
        }
      : { top: false, bottom: false };

    setEdges((currentEdges) =>
      currentEdges.top === nextEdges.top &&
      currentEdges.bottom === nextEdges.bottom
        ? currentEdges
        : nextEdges,
    );
  }, []);

  React.useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    // The content's height changes when any child grows or one is added, so
    // every child is watched, and the list again whenever it changes.
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(updateEdges);
    const observeChildren = () => {
      resizeObserver?.disconnect();
      resizeObserver?.observe(viewport);
      for (const child of Array.from(viewport.children)) resizeObserver?.observe(child);
      updateEdges();
    };
    const childObserver =
      typeof MutationObserver === "undefined" ? null : new MutationObserver(observeChildren);
    observeChildren();
    childObserver?.observe(viewport, { childList: true });

    viewport.addEventListener("scroll", updateEdges, { passive: true });
    window.addEventListener("resize", updateEdges);

    return () => {
      viewport.removeEventListener("scroll", updateEdges);
      window.removeEventListener("resize", updateEdges);
      resizeObserver?.disconnect();
      childObserver?.disconnect();
    };
  }, [updateEdges]);

  return (
    <div className={cn("relative min-h-0", className)}>
      <div
        ref={viewportRef}
        data-vertical-scroll-viewport
        className={cn(
          // overflow-x-hidden is load-bearing: setting only overflow-y makes
          // the x axis compute to `auto`, so a sub-pixel-wide child turns this
          // into a horizontally scrollable box. With the scrollbar hidden that
          // scroll is invisible but still draggable — the collapsed sidebar's
          // icons could be swiped sideways. This is a VERTICAL scroller only.
          "kleaf-scrollbar-hidden overflow-y-auto overflow-x-hidden overscroll-contain",
          viewportClassName,
        )}
      >
        {children}
      </div>

      <div
        aria-hidden="true"
        data-vertical-scroll-fade="top"
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 z-20 h-7 bg-gradient-to-b to-transparent transition-opacity duration-fast ease-kleaf",
          FADE_SURFACE_CLASSES[surface],
          edges.top ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        aria-hidden="true"
        data-vertical-scroll-fade="bottom"
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 z-20 h-7 bg-gradient-to-t to-transparent transition-opacity duration-fast ease-kleaf",
          FADE_SURFACE_CLASSES[surface],
          edges.bottom ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}

export { VerticalScrollFades };
