import { useState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel, useFormFill } from "@/components/ui/field";
import { FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { FactList } from "@/components/ui/page-header";
import { useFormErrors } from "@/hooks/use-form-errors";
import { t } from "@/lib/i18n";
import { maxLengths, savedReportSchema } from "@/lib/validation";

const MAX = maxLengths(savedReportSchema);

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
  const form = useFormErrors<"name">();
  const error = form.errors.name;
  const [name, setName] = useState(defaultName);

  useFormFill(open, [defaultName], () => {
    setName(defaultName);
    form.reset();
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const data = form.check(savedReportSchema, { name });
    if (data) onSave(data.name);
  };

  return (
    <FormDialogShell
      fields={form.fields}
      open={open}
      onClose={onClose}
      title={isEditing ? t("Update report") : t("Save report")}
    >
      <div>
        <div className="grid gap-5">
        <Field name="name">
          <FieldLabel htmlFor={`${uid}-report-name`} required>
            {t("Report name")}
          </FieldLabel>
          <Input
            id={`${uid}-report-name`}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              form.clear("name");
            }}
            placeholder={t("Name your report")}
            maxLength={MAX.name}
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
