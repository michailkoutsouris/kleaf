import * as React from "react";

import { cn } from "@/lib/utils";

type VerticalScrollFadesProps = {
  children: React.ReactNode;
  className?: string;
  viewportClassName?: string;
  surface?: "background" | "card" | "sidebar";
};

type VerticalScrollEdges = {
  top: boolean;
  bottom: boolean;
};

const EDGE_THRESHOLD = 1;

const FADE_SURFACE_CLASSES = {
  background: "via-background/70 from-background",
  card: "via-card/70 from-card",
  sidebar: "via-sidebar/70 from-sidebar",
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

    const content = viewport.firstElementChild;
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(updateEdges);
    const animationFrame = window.requestAnimationFrame(updateEdges);

    viewport.addEventListener("scroll", updateEdges, { passive: true });
    window.addEventListener("resize", updateEdges);
    resizeObserver?.observe(viewport);
    if (content) resizeObserver?.observe(content);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      viewport.removeEventListener("scroll", updateEdges);
      window.removeEventListener("resize", updateEdges);
      resizeObserver?.disconnect();
    };
  }, [updateEdges]);

  React.useEffect(() => {
    updateEdges();
  });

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
          "korvin-scrollbar-hidden overflow-y-auto overflow-x-hidden overscroll-contain",
          viewportClassName,
        )}
      >
        {children}
      </div>

      <div
        aria-hidden="true"
        data-vertical-scroll-fade="top"
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 z-20 h-7 bg-gradient-to-b to-transparent transition-opacity duration-200 ease-korvin",
          FADE_SURFACE_CLASSES[surface],
          edges.top ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        aria-hidden="true"
        data-vertical-scroll-fade="bottom"
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 z-20 h-7 bg-gradient-to-t to-transparent transition-opacity duration-200 ease-korvin",
          FADE_SURFACE_CLASSES[surface],
          edges.bottom ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}

export { VerticalScrollFades };
