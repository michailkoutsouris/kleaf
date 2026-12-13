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

/**
 * A code in running text, a fact or a cell: a SKU, serial or lot number, a
 * plate, a VIN, a path, a URL, a snippet to copy. Mono, so it reads as
 * typed; a record's id or a code of digits is a `Figure`.
 */
function Code({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="code" className={cn("font-mono", className)} {...props} />;
}

export { Code, Figure };
