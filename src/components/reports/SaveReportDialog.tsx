import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { Loader2, Save, X } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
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

  useEffect(() => {
    if (open) setName(defaultName);
  }, [open, defaultName]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogShell
        module="reports"
        title={isEditing ? t("Update report") : t("Save report")}
        description={t("Report configuration")}
        contentClassName="sm:max-w-lg"
      >
        <div className="space-y-4">
          <div className="rounded-md border bg-muted/40 p-3">
            <dl className="space-y-1.5">
              {summary.map((row, i) => (
                <div key={i} className="flex items-baseline justify-between gap-4 text-sm">
                  <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
                  <dd className="text-right font-medium">{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <FieldLabel htmlFor="report-name">{t("Report name")}</FieldLabel>
            <Input
              id="report-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("Name your report")}
              autoFocus
            />
          </div>
        </div>
        <FormDialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            <X />
            {t("Cancel")}
          </Button>
          <Button onClick={() => onSave(name.trim())} disabled={saving || !name.trim()}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save />}
            {isEditing ? t("Update report") : t("Save report")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
