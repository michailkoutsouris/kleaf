import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A secret shown once to copy or write down (a database key, an agent's
 * token, the recovery key): mono, selected whole on a click, broken
 * anywhere. `prominent` is for a key someone copies by hand.
 */
function SecretText({ prominent = false, className, ...props }: React.ComponentProps<"p"> & { prominent?: boolean }) {
  return (
    <p
      data-slot="secret-text"
      className={cn(
        "select-all break-all rounded-md border-hairline border-border bg-fill-sunken p-3 font-mono text-sm",
        prominent && "break-words p-4 text-center text-lg leading-relaxed tracking-wide",
        className,
      )}
      {...props}
    />
  );
}

export { SecretText };
