import * as React from "react";

import { Button, type ButtonProps } from "@/components/ui/button";
import type { Tone } from "@/components/ui/tone";

interface IconActionButtonProps extends Omit<ButtonProps, "size" | "variant"> {
  /** Row actions rest quiet so a table of them does not shout; only a removing action turns red under the pointer. */
  tone?: Extract<Tone, "neutral" | "danger">;
}

/** A record's small icon action: a table row's buttons, a list row's remove, a record menu's trigger. */
const IconActionButton = React.forwardRef<HTMLButtonElement, IconActionButtonProps>(
  ({ tone = "neutral", ...props }, ref) => (
    <Button ref={ref} variant={tone === "danger" ? "quiet-danger" : "quiet"} size="icon-sm" {...props} />
  ),
);
IconActionButton.displayName = "IconActionButton";

export { IconActionButton };
