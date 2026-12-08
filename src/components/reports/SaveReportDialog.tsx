import { useEffect, useRef, useState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { FactList } from "@/components/ui/page-header";
import { t } from "@/lib/i18n";

interface SaveReportDialogProps {
  open: boolean;
  onClose: () => void;
  defaultName: string;
  isEditing: boolean;
  saving: boolean;
  /** The current report configuration, as label/value lines to preview. */
  summary: Array<{ label: string; value: string }>;
  onSave: (name: string) => void;
}

/** Names the current report and shows exactly which options/filters it captures
 *  before saving. */
export function SaveReportDialog({
  open,
  onClose,
  defaultName,
  isEditing,
  saving,
  summary,
  onSave,
}: SaveReportDialogProps) {
  const uid = useId();
  const [name, setName] = useState(defaultName);
  // Shown under the name once a save is refused for it, and cleared as it is typed.
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(defaultName);
    setError(undefined);
  }, [open, defaultName]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError(t("Report name is required"));
      input.current?.focus();
      return;
    }
    onSave(name.trim());
  };

  return (
    <FormDialogShell
      open={open}
      onClose={onClose}
      title={isEditing ? t("Update report") : t("Save report")}
      
    >
      <div>
        <div className="grid gap-5">
        <Field>
          <FieldLabel htmlFor={`${uid}-report-name`}>
            {t("Report name")} <span className="kleaf-dialog-required">*</span>
          </FieldLabel>
          <Input
            ref={input}
            id={`${uid}-report-name`}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(undefined);
            }}
            placeholder={t("Name your report")}
            autoFocus
            aria-required="true"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${uid}-report-name-error` : undefined}
          />
          {error && <FieldError id={`${uid}-report-name-error`}>{error}</FieldError>}
        </Field>
        {/* What the saved report will hold. */}
        <FactList items={summary} />
        </div>
        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button onClick={submit} type="submit" loading={saving} loadingLabel={t("Saving…")}>
            <FloppyDiskIcon />
            {isEditing ? t("Update report") : t("Save report")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
}
