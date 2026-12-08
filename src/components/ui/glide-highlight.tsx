import { useLayoutEffect, useMemo, useRef } from "react";

import { SlidingIndicator, useActiveBox } from "@/components/ui/sliding-indicator";

// The row the highlight sits under: the one the keyboard or pointer is on, or the chosen one.
const ACTIVE_ROW =
  '.kleaf-option:is([data-highlighted], [data-selected="true"]):not([aria-disabled="true"], [data-disabled]:not([data-disabled="false"]))';

/**
 * A menu's moving highlight (dropdown, context menu, select, command list):
 * the shared sliding indicator, inside the list it is rendered in.
 */
export function GlideHighlight() {
  const pill = useRef<HTMLSpanElement>(null);
  // The list is whatever element the menu rendered this in; it has no ref of its own here.
  const list = useMemo(() => ({ get current() { return pill.current?.parentElement ?? null; } }), []);
  const box = useActiveBox(list, {
    active: ACTIVE_ROW,
    items: ".kleaf-option",
    attributes: ["data-highlighted", "data-selected", "aria-disabled", "data-disabled"],
  });

  // While the highlight shows, the rows drop their own hover wash (index.css).
  const shown = box.opacity > 0;
  useLayoutEffect(() => {
    const element = list.current;
    element?.toggleAttribute("data-glide-active", shown);
    return () => element?.removeAttribute("data-glide-active");
  }, [list, shown]);

  return <SlidingIndicator ref={pill} box={box} className="kleaf-glide-highlight" />;
}
