import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A figure in running text or a fact: an amount, a count, a code made of
 * digits. Mono with tabular digits, so figures line up and don't jiggle as
 * they change; `negative` draws a figure below zero in the danger colour.
 */
function Figure({ negative = false, className, ...props }: React.ComponentProps<"span"> & { negative?: boolean }) {
  return <span data-slot="figure" className={cn("font-mono tabular-nums", negative && "text-destructive", className)} {...props} />;
}

export { Figure };
