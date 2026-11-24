import * as React from "react";

import { cn } from "@/lib/utils";

type HorizontalScrollFadesProps = {
  children: React.ReactNode;
  className?: string;
  viewportClassName?: string;
};

type HorizontalScrollEdges = {
  left: boolean;
  right: boolean;
};

const EDGE_THRESHOLD = 1;

function HorizontalScrollFades({
  children,
  className,
  viewportClassName,
}: HorizontalScrollFadesProps) {
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState<HorizontalScrollEdges>({
    left: false,
    right: false,
  });

  const updateEdges = React.useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const hasOverflow =
      viewport.scrollWidth - viewport.clientWidth > EDGE_THRESHOLD;
    const nextEdges = hasOverflow
      ? {
          left: viewport.scrollLeft > EDGE_THRESHOLD,
          right:
            viewport.scrollLeft + viewport.clientWidth <
            viewport.scrollWidth - EDGE_THRESHOLD,
        }
      : { left: false, right: false };

    setEdges((currentEdges) =>
      currentEdges.left === nextEdges.left &&
      currentEdges.right === nextEdges.right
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
    <div className={cn("relative min-w-0", className)}>
      <div
        ref={viewportRef}
        data-horizontal-scroll-viewport
        className={cn(
          "korvin-scrollbar-hidden overflow-x-auto",
          viewportClassName,
        )}
      >
        {children}
      </div>

      <div
        aria-hidden="true"
        data-horizontal-scroll-fade="left"
        className={cn(
          "pointer-events-none absolute inset-y-0 left-0 z-20 w-12 bg-gradient-to-r from-background via-background/70 to-transparent transition-opacity duration-200 ease-korvin",
          edges.left ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        aria-hidden="true"
        data-horizontal-scroll-fade="right"
        className={cn(
          "pointer-events-none absolute inset-y-0 right-0 z-20 w-12 bg-gradient-to-l from-background via-background/70 to-transparent transition-opacity duration-200 ease-korvin",
          edges.right ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}

export { HorizontalScrollFades };
