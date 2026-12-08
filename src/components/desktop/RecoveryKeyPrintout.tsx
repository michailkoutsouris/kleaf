// The recovery key with its safe-keeping reminder, a print button and the
// "I have stored it" check: shown when a business file is created and when a
// new recovery key is issued. Printing shows only this sheet (kleaf-print-sheet).
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel } from "@/components/ui/field";
import { PrinterIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";

export function RecoveryKeyPrintout({
  recoveryKey,
  stored,
  onStoredChange,
}: {
  recoveryKey: string;
  stored: boolean;
  onStoredChange: (stored: boolean) => void;
}) {
  return (
    <div className="kleaf-print-sheet space-y-4">
      <p className="text-sm text-muted-foreground">
        {t(
          "If you forget your passphrase, this key is the only way to open your business file. Print it or write it down and keep it somewhere safe, away from this computer. Anyone who has it can open your records.",
        )}
      </p>
      <p
        aria-label={t("Recovery key")}
        className="select-all break-words rounded-md border border-border bg-fill-sunken p-4 text-center font-mono text-lg leading-relaxed tracking-wide"
      >
        {recoveryKey}
      </p>
      <Button variant="outline" className="w-full print:hidden" onClick={() => window.print()}>
        <PrinterIcon className="h-4 w-4" />
        {t("Print recovery key")}
      </Button>
      <div className="flex items-center gap-2 print:hidden">
        <Checkbox id="recovery-key-stored" checked={stored} onCheckedChange={(value) => onStoredChange(value === true)} />
        <FieldLabel htmlFor="recovery-key-stored">{t("I have stored my recovery key somewhere safe")}</FieldLabel>
      </div>
    </div>
  );
}
