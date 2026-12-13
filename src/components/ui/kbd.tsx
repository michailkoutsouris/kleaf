import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A key, drawn beside what it triggers: decoration, so hidden from assistive
 * tech (the control carries `aria-keyshortcuts`). `macro`: the shortcut shown
 * while the master key is held, on the accent. Callers place it; the look is
 * the `.kleaf-key-hint` / `.kleaf-macro-key` class in index.css.
 */
function Kbd({ macro = false, className, ...props }: React.HTMLAttributes<HTMLElement> & { macro?: boolean }) {
  return <kbd aria-hidden="true" className={cn(macro ? "kleaf-macro-key" : "kleaf-key-hint", className)} {...props} />;
}

export { Kbd };
