import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button, type ButtonProps } from "@/components/ui/button";
import { addWording, type AddKind } from "@/lib/record-wording";

/** THE button that adds a record (a page's primary action, an empty list's action): the animated plus and the kind's add label. */
export function AddRecordButton({ kind, ...props }: Omit<ButtonProps, "children"> & { kind: AddKind }) {
  return (
    <Button {...props}>
      <AnimatedAddIcon />
      {addWording(kind)}
    </Button>
  );
}
