import * as React from "react";

import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";

/* ------------------------------------------------------------------ */
/*  Field                                                               */
/* ------------------------------------------------------------------ */

// A FieldLabel with no htmlFor names the select in its Field (see
// useFieldLabelId): a select trigger is a button the label can't point at
// unless both carry matching ids.
const FieldLabelContext = React.createContext<{
  labelId: string;
  bare: boolean;
  setBare: (bare: boolean) => void;
} | null>(null);

function Field({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const labelId = React.useId();
  const [bare, setBare] = React.useState(false);
  const label = React.useMemo(() => ({ labelId, bare, setBare }), [labelId, bare]);
  return (
    <FieldLabelContext.Provider value={label}>
      <div
        role="group"
        data-slot="field"
        className={cn("group/field flex w-full flex-col gap-2", className)}
        {...props}
      />
    </FieldLabelContext.Provider>
  );
}
Field.displayName = "Field";

/** The id of the enclosing Field's label when it points at no control, for the control to name itself by. */
function useFieldLabelId() {
  const label = React.useContext(FieldLabelContext);
  return label?.bare ? label.labelId : undefined;
}

/* ------------------------------------------------------------------ */
/*  FieldLabel                                                          */
/* ------------------------------------------------------------------ */

function FieldLabel({
  className,
  ...props
}: React.ComponentProps<typeof Label>) {
  const field = React.useContext(FieldLabelContext);
  const bare = Boolean(field) && !props.htmlFor && !props.id;
  const setBare = field?.setBare;
  React.useLayoutEffect(() => {
    if (!bare || !setBare) return;
    setBare(true);
    return () => setBare(false);
  }, [bare, setBare]);
  return (
    <Label
      id={bare ? field!.labelId : undefined}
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

/* ------------------------------------------------------------------ */
/*  FieldWarning                                                        */
/* ------------------------------------------------------------------ */

/** A value that looks wrong but still saves; the control points at it with aria-describedby. */
function FieldWarning({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-warning"
      className={cn("text-sm font-normal text-[hsl(var(--warning-foreground))]", className)}
      {...props}
    />
  );
}
FieldWarning.displayName = "FieldWarning";

export { Field, FieldLabel, FieldError, FieldWarning, useFieldLabelId };
