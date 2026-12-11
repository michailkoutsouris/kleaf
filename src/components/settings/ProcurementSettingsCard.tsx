import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { MoneyInput } from "@/components/ui/money-input";
import { t } from "@/lib/i18n";
import { saveProcurementSettings } from "@/lib/settings-storage";
import { useSettings } from "@/context/BusinessContext";
import { useSave } from "@/hooks/use-save";

/** Ties the header Save button to the form it lives outside of. */
const FORM_ID = "po-approval-form";

/**
 * Organization Settings → Procurement card. Purchase orders at or over the
 * approval threshold need approving before they can advance status or receive
 * stock. Empty = approvals off.
 */
export function ProcurementSettingsCard() {
  const { data } = useSettings();
  const [threshold, setThreshold] = useState("");
  const { saving, save } = useSave();

  useEffect(() => {
    const value = data?.procurement?.poApprovalThreshold;
    setThreshold(value == null ? "" : String(value));
  }, [data?.procurement?.poApprovalThreshold]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await save(() => saveProcurementSettings({ poApprovalThreshold: threshold.trim() === "" ? null : Number(threshold) }), {
      description: threshold.trim() === "" ? t("PO approvals are off.") : t("Orders at or over the threshold now require approval."),
    });
  };

  return (
    <SettingsSection
      title={t("Procurement approvals")}
      description={t(
        "Purchase orders at or over this amount need approval before they can advance or receive stock. Leave empty to disable.",
      )}
      actions={
        // The button sits in the section header, outside the <form>; `form`
        // still submits it, so the existing onSubmit handler is untouched.
        <Button
          type="submit"
          form={FORM_ID} loading={saving} loadingLabel={t("Saving…")}
          disabled={saving}
        >
          <FloppyDiskIcon />
          {t("Save")}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit}>
        <SettingsPanel>
          <SettingsRow
            wideControl
            title={t("Approval threshold")}
            description={t("Leave empty to disable approvals.")}
          >
            <MoneyInput
              id="po-approval-threshold"
              inputMode="decimal"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              placeholder={t("Off")}
              aria-label={t("Approval threshold")}
            />
          </SettingsRow>
        </SettingsPanel>
      </form>
    </SettingsSection>
  );
}
