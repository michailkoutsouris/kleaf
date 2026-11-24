import * as React from "react";

import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";

/* ------------------------------------------------------------------ */
/*  Field                                                               */
/* ------------------------------------------------------------------ */

function Field({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      role="group"
      data-slot="field"
      className={cn("group/field flex w-full flex-col gap-2", className)}
      {...props}
    />
  );
}
Field.displayName = "Field";

/* ------------------------------------------------------------------ */
/*  FieldLabel                                                          */
/* ------------------------------------------------------------------ */

function FieldLabel({
  className,
  ...props
}: React.ComponentProps<typeof Label>) {
  return (
    <Label
      data-slot="field-label"
      className={cn(
        // Universal dialog field-label style (font/size/colour/position). This
        // is the single source of truth so a bare <FieldLabel> looks identical
        // to one with the explicit class string scattered across older dialogs.
        "flex w-fit gap-2 text-[0.78rem] font-medium leading-[1.3] tracking-normal text-muted-foreground group-data-[disabled=true]/field:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
FieldLabel.displayName = "FieldLabel";

/* ------------------------------------------------------------------ */
/*  FieldDescription                                                    */
/* ------------------------------------------------------------------ */

function FieldDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-description"
      className={cn(
        "text-sm font-normal leading-normal text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}
FieldDescription.displayName = "FieldDescription";

/* ------------------------------------------------------------------ */
/*  FieldError                                                          */
/* ------------------------------------------------------------------ */

function FieldError({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      role="alert"
      data-slot="field-error"
      className={cn("text-sm font-normal text-destructive", className)}
      {...props}
    />
  );
}
FieldError.displayName = "FieldError";

export { Field, FieldLabel, FieldError };
