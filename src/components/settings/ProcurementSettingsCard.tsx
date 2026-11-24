import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { Loader2, Save } from "@/components/ui/phosphor-icons";
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-panel";
import { MoneyInput } from "@/components/ui/money-input";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

/** Ties the header Save button to the form it lives outside of. */
const FORM_ID = "po-approval-form";

/**
 * Organization Settings → Procurement card (owner/admin). Purchase orders at
 * or over the approval threshold need an owner/admin approval before they can
 * advance status or receive stock. Empty = approvals off.
 */
export function ProcurementSettingsCard() {
  const { toast } = useToast();
  const { data } = useRpcQuery<{
    procurement?: { poApprovalThreshold: number | null };
  }>(api.settings.getSettings, {});
  const [threshold, setThreshold] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const value = data?.procurement?.poApprovalThreshold;
    setThreshold(value == null ? "" : String(value));
  }, [data?.procurement?.poApprovalThreshold]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await rpcMutation(rpcApi.settings.updateProcurementSettings, {
        poApprovalThreshold: threshold.trim() === "" ? null : Number(threshold),
        clientMutationId: createClientMutationId(),
      });
      invalidateRpc([rpcApi.settings.getSettings]);
      toast({
        title: t("Changes saved"),
        description:
          threshold.trim() === ""
            ? t("PO approvals are off.")
            : t("Orders at or over the threshold now require approval."),
      });
    } catch (err) {
      toast({
        title: t("Couldn't save changes"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection
      title={t("Procurement approvals")}
      description={t(
        "Purchase orders at or over this amount need an owner/admin approval before they can advance or receive stock. Leave empty to disable.",
      )}
      actions={
        // The button sits in the section header, outside the <form>; `form`
        // still submits it, so the existing onSubmit handler is untouched.
        <Button
          type="submit"
          form={FORM_ID}
          size="settings-action"
          disabled={saving}
        >
          <SettingsButtonContent
            icon={
              saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )
            }
            label={saving ? t("Saving...") : t("Save")}
          />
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
