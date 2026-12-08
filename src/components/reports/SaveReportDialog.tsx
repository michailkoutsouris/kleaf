import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { FactList } from "@/components/ui/page-header";
import { t } from "@/lib/i18n";

interface SaveReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
  onOpenChange,
  defaultName,
  isEditing,
  saving,
  summary,
  onSave,
}: SaveReportDialogProps) {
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogShell
        title={isEditing ? t("Update report") : t("Save report")}
        contentClassName="sm:max-w-lg"
      >
        <form onSubmit={submit} noValidate>
          <div className="grid gap-5">
          <Field>
            <FieldLabel htmlFor="report-name">
              {t("Report name")} <span className="kleaf-dialog-required">*</span>
            </FieldLabel>
            <Input
              ref={input}
              id="report-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(undefined);
              }}
              placeholder={t("Name your report")}
              autoFocus
              aria-required="true"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "report-name-error" : undefined}
            />
            {error && <FieldError id="report-name-error">{error}</FieldError>}
          </Field>
          {/* What the saved report will hold. */}
          <FactList items={summary} />
          </div>
          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={saving} loadingLabel={t("Saving…")}>
              <FloppyDiskIcon />
              {isEditing ? t("Update report") : t("Save report")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
}
