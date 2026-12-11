import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";

import { cn } from "@/lib/utils";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/lib/i18n";
import { NOTES_MAX } from "@/shared/field-limits";

/* ------------------------------------------------------------------ */
/*  Field                                                               */
/* ------------------------------------------------------------------ */

// What a Field tells the picker trigger inside it (see useFieldControl): a
// FieldLabel with no htmlFor names it (a trigger is a button the label can't
// point at unless both carry matching ids), and a refused field marks it
// invalid and points it at the FieldError under it.
const FieldContext = React.createContext<{
  labelId: string;
  bare: boolean;
  setBare: (bare: boolean) => void;
  invalid: boolean;
  errorId: string;
  hasError: boolean;
  setHasError: (has: boolean) => void;
} | null>(null);

/**
 * A form's named fields, so its submit can focus the first refused one without
 * DOM ids: a Field with a `name` registers itself with the registry its
 * FormDialogShell was given (`fields`).
 */
export interface FieldRegistry {
  /** Focuses the first field, in the order they appear, whose name has a refusal; true when one was found. */
  focusFirstInvalid: (refused: Record<string, unknown>) => boolean;
  /** Focuses the named field's control. */
  focus: (name: string) => boolean;
  /** Whether a field by this name is on screen to show its refusal. */
  has: (name: string) => boolean;
}

interface FieldRegistryImpl extends FieldRegistry {
  register: (name: string, element: HTMLElement | null) => void;
}

export const FieldRegistryContext = React.createContext<FieldRegistry | null>(null);

const FOCUSABLE =
  "input:not([type='hidden']):not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex='-1'])";

export function useFieldRegistry(): FieldRegistry {
  return React.useMemo<FieldRegistryImpl>(() => {
    const fields = new Map<string, HTMLElement>();
    return {
      register: (name, element) => {
        if (element) fields.set(name, element);
        else fields.delete(name);
      },
      focusFirstInvalid: (refused) => {
        const first = [...fields]
          .filter(([name, element]) => refused[name] && element.isConnected)
          .map(([, element]) => element)
          .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))[0];
        if (!first) return false;
        (first.querySelector<HTMLElement>(FOCUSABLE) ?? first).focus();
        return true;
      },
      focus(name) {
        return this.focusFirstInvalid({ [name]: true });
      },
      has: (name) => Boolean(fields.get(name)?.isConnected),
    };
  }, []);
}

/**
 * Fills a dialog's form each time it opens, and again when what it shows
 * changes (the record, a preset start, a currency that loaded late). It runs
 * while rendering, not in an effect, so every field mounts with its value:
 * a field that writes a default into an empty value as it mounts (the phone
 * field's calling code) is never overwritten by a later fill, and nothing of
 * the last record opened shows for a frame. `fill` sets every field, the
 * blank defaults included, so nothing needs resetting on close.
 */
export function useFormFill(open: boolean, deps: readonly unknown[], fill: () => void) {
  // Starts as "closed", so a dialog that mounts closed renders once.
  const [filledFor, setFilledFor] = React.useState<readonly unknown[]>(() => [false, ...deps]);
  const key = [open, ...deps];
  if (key.length !== filledFor.length || key.some((value, index) => !Object.is(value, filledFor[index]))) {
    setFilledFor(key);
    if (open) fill();
  }
}

function Field({
  className,
  name,
  invalid,
  ...props
}: React.ComponentProps<"div"> & {
  /** Registers the field with its form's registry, under this name. */
  name?: string;
  /** The field was refused: a picker inside takes the red edge an invalid input has. */
  invalid?: boolean;
}) {
  const labelId = React.useId();
  const errorId = React.useId();
  const [bare, setBare] = React.useState(false);
  const [hasError, setHasError] = React.useState(false);
  const context = React.useMemo(
    () => ({ labelId, bare, setBare, invalid: Boolean(invalid), errorId, hasError, setHasError }),
    [labelId, bare, invalid, errorId, hasError],
  );
  const registry = React.useContext(FieldRegistryContext) as FieldRegistryImpl | null;
  const register = React.useCallback(
    (element: HTMLDivElement | null) => {
      if (name) registry?.register(name, element);
    },
    [registry, name],
  );
  return (
    <FieldContext.Provider value={context}>
      <div
        ref={register}
        role="group"
        data-slot="field"
        className={cn("group/field flex w-full flex-col gap-1.5", className)}
        {...props}
      />
    </FieldContext.Provider>
  );
}
Field.displayName = "Field";

/**
 * The ARIA a picker trigger takes from its Field: named by a bare FieldLabel,
 * invalid when the field was refused, described by its FieldError. Props the
 * trigger is given win.
 */
function useFieldControl(props: {
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-invalid"?: React.AriaAttributes["aria-invalid"];
  "aria-describedby"?: string;
}) {
  const field = React.useContext(FieldContext);
  const invalid = props["aria-invalid"] ?? (field?.invalid || undefined);
  return {
    "aria-labelledby": props["aria-labelledby"] ?? (props["aria-label"] || !field?.bare ? undefined : field.labelId),
    "aria-invalid": invalid,
    "aria-describedby":
      [props["aria-describedby"], invalid && field?.hasError ? field.errorId : undefined].filter(Boolean).join(" ") || undefined,
  };
}

/* ------------------------------------------------------------------ */
/*  FieldLabel                                                          */
/* ------------------------------------------------------------------ */

/**
 * THE form label, and the app's only label element. Its look lives here; it
 * sits in by its control's corner when it is a Field's own label (index.css,
 * keyed on the slots).
 */
function FieldLabel({
  className,
  required,
  children,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root> & {
  /** Marks the field required with the asterisk after the label. */
  required?: boolean;
}) {
  const field = React.useContext(FieldContext);
  const bare = Boolean(field) && !props.htmlFor && !props.id;
  const setBare = field?.setBare;
  React.useLayoutEffect(() => {
    if (!bare || !setBare) return;
    setBare(true);
    return () => setBare(false);
  }, [bare, setBare]);
  return (
    <LabelPrimitive.Root
      id={bare ? field!.labelId : undefined}
      data-slot="field-label"
      className={cn(
        "flex w-fit gap-1 text-control font-medium leading-[1.3] tracking-normal text-secondary-foreground",
        // Dimmed with a disabled field, or with the disabled checkbox (a `peer`) before it.
        "group-data-[disabled=true]/field:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
        className,
      )}
      {...props}
    >
      {children}
      {required ? <span className="kleaf-dialog-required">*</span> : null}
    </LabelPrimitive.Root>
  );
}
FieldLabel.displayName = "FieldLabel";

/* ------------------------------------------------------------------ */
/*  FieldRow                                                            */
/* ------------------------------------------------------------------ */

/** Fields side by side in a form: two (the default) or three equal columns. */
function FieldRow({
  columns = 2,
  className,
  ...props
}: React.ComponentProps<"div"> & { columns?: 2 | 3 }) {
  return (
    <div
      data-slot="field-row"
      className={cn("grid gap-4", columns === 3 ? "grid-cols-3" : "grid-cols-2", className)}
      {...props}
    />
  );
}
FieldRow.displayName = "FieldRow";

/* ------------------------------------------------------------------ */
/*  FieldError                                                          */
/* ------------------------------------------------------------------ */

function FieldError({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const field = React.useContext(FieldContext);
  const setHasError = field?.setHasError;
  const own = Boolean(field) && !props.id;
  React.useLayoutEffect(() => {
    if (!own || !setHasError) return;
    setHasError(true);
    return () => setHasError(false);
  }, [own, setHasError]);
  return (
    <div
      id={own ? field!.errorId : undefined}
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
      className={cn("text-control leading-snug text-warning-foreground", className)}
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
/*  PickerFrame                                                         */
/* ------------------------------------------------------------------ */

/**
 * The value contract every picker shares (entity, location, country, currency,
 * date, date-time, time, range): an optional `label` with the required mark
 * above it, and an `error` under it. `error` as text shows under the picker;
 * `true` only marks the trigger (the message is elsewhere, `aria-describedby`).
 * With no label the picker is a bare control (a table row, or a caller's own Field).
 */
export interface PickerFieldProps {
  label?: React.ReactNode;
  required?: boolean;
  error?: React.ReactNode;
  /** Registers the field with its form, so a refused save can focus it. */
  name?: string;
}

function PickerFrame({
  label,
  required,
  error,
  name,
  id,
  disabled,
  className,
  children,
}: PickerFieldProps & { id?: string; disabled?: boolean; className?: string; children: React.ReactNode }) {
  const message = error === true ? null : error || null;
  if (label == null && !message && !name) return <>{children}</>;
  return (
    <Field name={name} invalid={Boolean(error)} className={className} data-disabled={disabled || undefined}>
      {label != null ? (
        <FieldLabel htmlFor={id} required={required}>
          {label}
        </FieldLabel>
      ) : null}
      {children}
      {message ? <FieldError>{message}</FieldError> : null}
    </Field>
  );
}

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

/* ------------------------------------------------------------------ */
/*  NotesSection                                                        */
/* ------------------------------------------------------------------ */


/**
 * A form's closing Notes group: the section title names the box, so its own
 * label is for screen readers only. `error` (a refusal) goes under the box,
 * children (a notice about the whole form) under that.
 */
function NotesSection({
  value,
  onChange,
  name,
  placeholder = t("Optional"),
  rows = 2,
  maxLength = NOTES_MAX,
  error,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Textarea>, "value" | "onChange" | "id" | "name"> & {
  error?: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  /** Registers the field with its form, so a refused save can focus it. */
  name?: string;
}) {
  const id = React.useId();
  return (
    <FieldSection title={t("Notes")}>
      <Field name={name}>
        <FieldLabel htmlFor={id} className="sr-only">
          {t("Notes")}
        </FieldLabel>
        <Textarea
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          rows={rows}
          maxLength={maxLength}
          {...props}
        />
        {error}
      </Field>
      {children}
    </FieldSection>
  );
}

export { NotesSection };
export { Field, FieldLabel, FieldError, FieldHint, FieldRow, FieldSection, FieldToggle, FieldWarning, PickerFrame, useFieldControl };
