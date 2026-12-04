import * as React from "react";

import { cn } from "@/lib/utils";

type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "kleaf-field-control flex min-h-[5rem] w-full rounded-md border border-input bg-input px-[var(--control-px)] py-2.5 text-sm text-foreground transition-[background-color,border-color,box-shadow,color] duration-fast ease-kleaf placeholder:text-subtle focus-visible:border-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";

export { Textarea };
