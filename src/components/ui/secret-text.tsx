import * as React from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { t } from "@/lib/i18n";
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

/** A passphrase typed in full (a new one, or its repeat), with the field's own error. */
function PassphraseField({
  id,
  name = id,
  label,
  value,
  onChange,
  error,
  autoComplete = "off",
  autoFocus,
}: {
  id: string;
  /** The field's name in the form's field registry, which focuses it when refused. */
  name?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  autoComplete?: string;
  autoFocus?: boolean;
}) {
  return (
    <Field name={name}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <PasswordInput
        id={id}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  );
}

/**
 * What opens the business file: its passphrase, or the recovery key, with the
 * link in the label row that switches between them.
 */
function UnlockSecretField({
  id,
  passphraseLabel = t("Passphrase"),
  useRecoveryKey,
  value,
  onChange,
  onToggle,
  autoComplete = "off",
  autoFocus,
}: {
  id: string;
  passphraseLabel?: string;
  /** The passphrase input's (`current-password` where the system may fill it). */
  autoComplete?: string;
  useRecoveryKey: boolean;
  value: string;
  onChange: (value: string) => void;
  onToggle: () => void;
  autoFocus?: boolean;
}) {
  return (
    <Field>
      <div className="kleaf-field-label-row flex flex-wrap items-baseline justify-between gap-x-3">
        <FieldLabel htmlFor={id}>{useRecoveryKey ? t("Recovery key") : passphraseLabel}</FieldLabel>
        <Button type="button" variant="link" className="h-auto whitespace-normal px-0 py-1 text-right text-xs" onClick={onToggle}>
          {useRecoveryKey ? t("Use the passphrase instead") : t("Use the recovery key instead")}
        </Button>
      </div>
      {useRecoveryKey ? (
        <Input
          id={id}
          autoComplete="off"
          autoFocus={autoFocus}
          className="font-mono"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <PasswordInput
          id={id}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

export { PassphraseField, SecretText, UnlockSecretField };
