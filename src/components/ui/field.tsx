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
        className={cn("group/field flex w-full flex-col gap-1.5", className)}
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
        "flex w-fit gap-1 text-control font-medium leading-[1.3] tracking-normal text-secondary-foreground group-data-[disabled=true]/field:opacity-50",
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
      className={cn("text-control leading-snug text-destructive", className)}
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
      className={cn("text-control leading-snug text-[hsl(var(--warning-foreground))]", className)}
      {...props}
    />
  );
}
FieldWarning.displayName = "FieldWarning";

/* ------------------------------------------------------------------ */
/*  FieldHint                                                           */
/* ------------------------------------------------------------------ */

/** Help text under a control: one or two lines in the caption size. */
function FieldHint({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-hint"
      className={cn("text-xs leading-snug text-muted-foreground", className)}
      {...props}
    />
  );
}
FieldHint.displayName = "FieldHint";

/* ------------------------------------------------------------------ */
/*  FieldToggle                                                         */
/* ------------------------------------------------------------------ */

/**
 * A switch or checkbox setting in a form: its label and one line of help at
 * the leading edge, the control (the child) at the trailing edge.
 */
function FieldToggle({
  label,
  description,
  htmlFor,
  className,
  children,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  /** The id of the switch or checkbox, so the label toggles it. */
  htmlFor: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      data-slot="field-toggle"
      className={cn("flex items-center justify-between gap-4", className)}
    >
      <div className="min-w-0 space-y-0.5">
        <FieldLabel htmlFor={htmlFor} className="cursor-pointer">
          {label}
        </FieldLabel>
        {description ? <FieldHint>{description}</FieldHint> : null}
      </div>
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  );
}
FieldToggle.displayName = "FieldToggle";

/* ------------------------------------------------------------------ */
/*  FieldSection                                                        */
/* ------------------------------------------------------------------ */

/**
 * A titled group of fields in a form. The title sits in a side column on a
 * wide dialog and above the fields on a narrow one; sections are divided by a
 * hairline. The title is an h3: a dialog's own title is the h2 above it.
 */
function FieldSection({
  title,
  description,
  stacked = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** The title over the content (a table, a list) instead of beside it; it then sits in by the content's corner. */
  stacked?: boolean;
}) {
  return (
    <section
      data-slot="field-section"
      data-stacked={stacked || undefined}
      className={cn(
        "grid gap-x-6 gap-y-3 border-t border-border py-5 first:border-t-0 first:pt-1 last:pb-1",
        stacked ? "grid-cols-1" : "grid-cols-[10.5rem_minmax(0,1fr)]",
        className,
      )}
      {...props}
    >
      <div className="space-y-1">
        <h3 className="text-control font-medium text-heading">{title}</h3>
        {description ? <p className="text-xs leading-snug text-muted-foreground">{description}</p> : null}
      </div>
      {/* One shrinkable column: a wide table scrolls in its own frame, never the dialog sideways. */}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">{children}</div>
    </section>
  );
}
FieldSection.displayName = "FieldSection";

export { Field, FieldLabel, FieldError, FieldHint, FieldSection, FieldToggle, FieldWarning, useFieldLabelId };
