import * as React from "react";

import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button, type ButtonProps } from "@/components/ui/button";
import { addWording, type AddKind } from "@/lib/record-wording";

/** THE button that adds a record (a page's primary action, an empty list's action): the animated plus and the kind's add label. */
// forwardRef: a dialog footer takes its submit button's ref, the button Enter presses.
export const AddRecordButton = React.forwardRef<HTMLButtonElement, Omit<ButtonProps, "children"> & { kind: AddKind }>(
  ({ kind, ...props }, ref) => (
    <Button ref={ref} {...props}>
      <AnimatedAddIcon />
      {addWording(kind)}
    </Button>
  ),
);
AddRecordButton.displayName = "AddRecordButton";
