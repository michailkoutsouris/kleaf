import * as React from "react";

import { cn } from "@/lib/utils";

import { useScrollEdges, type ScrollAxis } from "./use-scroll-edges";

type ScrollFadesProps = {
  axis: ScrollAxis;
  children: React.ReactNode;
  className?: string;
  viewportClassName?: string;
  /** The colour the fades melt into: the page, or a card or dialog. */
  surface?: "background" | "card";
};

const FADE_SURFACE_CLASSES = {
  background: "via-background/70 from-background",
  card: "via-card/70 from-card",
} as const;

const AXIS = {
  x: {
    frame: "relative min-w-0",
    viewport: "overflow-x-auto",
    viewportData: "data-horizontal-scroll-viewport",
    fadeData: "data-horizontal-scroll-fade",
    start: ["left", "inset-y-0 left-0 w-12 bg-gradient-to-r"],
    end: ["right", "inset-y-0 right-0 w-12 bg-gradient-to-l"],
  },
  y: {
    frame: "relative min-h-0",
    // overflow-x-hidden is load-bearing: setting only overflow-y makes the x
    // axis compute to `auto`, so a sub-pixel-wide child turns this into a
    // horizontally scrollable box, invisible with the scrollbar hidden but
    // still draggable.
    viewport: "overflow-y-auto overflow-x-hidden overscroll-contain",
    viewportData: "data-vertical-scroll-viewport",
    fadeData: "data-vertical-scroll-fade",
    start: ["top", "inset-x-0 top-0 h-7 bg-gradient-to-b"],
    end: ["bottom", "inset-x-0 bottom-0 h-7 bg-gradient-to-t"],
  },
} as const;

/** A scroller with a hidden scrollbar that fades its edges while there is more to scroll that way. */
function ScrollFades({ axis, children, className, viewportClassName, surface = "background" }: ScrollFadesProps) {
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(viewportRef, axis);
  const look = AXIS[axis];
  const fade = (side: "start" | "end") => {
    const [name, place] = look[side];
    return (
      <div
        aria-hidden="true"
        {...{ [look.fadeData]: name }}
        className={cn(
          "pointer-events-none absolute z-20 to-transparent transition-opacity duration-fast ease-kleaf",
          place,
          FADE_SURFACE_CLASSES[surface],
          edges[side] ? "opacity-100" : "opacity-0",
        )}
      />
    );
  };

  return (
    <div className={cn(look.frame, className)}>
      <div ref={viewportRef} {...{ [look.viewportData]: "" }} className={cn("kleaf-scrollbar-hidden", look.viewport, viewportClassName)}>
        {children}
      </div>
      {fade("start")}
      {fade("end")}
    </div>
  );
}

export { ScrollFades };
