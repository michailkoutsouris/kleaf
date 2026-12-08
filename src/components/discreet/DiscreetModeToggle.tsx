// The top bar's discreet mode switch (docs/discreet-mode.md). On at one click, with nothing to
// confirm; off only with the business file's passphrase, so the person the screen was turned
// towards cannot turn it off.
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { PasswordInput } from "@/components/ui/password-input";
import { EyeIcon, EyeSlashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { desktopErrorText, succeeded, type KleafDesktop } from "@/lib/desktop";
import { dismissDiscreetNotice, onDiscreetOffRequest } from "@/lib/discreet-mode";
import { isDiscreet, setDiscreet, useDiscreet } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function DiscreetModeToggle({ api }: { api: KleafDesktop }) {
  const discreet = useDiscreet();
  const { toast } = useToast();
  const [asking, setAsking] = useState(false);

  // The notice a closed dialog leaves has a button that asks for the same dialog.
  useEffect(() => onDiscreetOffRequest(() => isDiscreet() && setAsking(true)), []);

  const turnOn = () => {
    setDiscreet(true);
    toast({ title: t("Discreet mode is on"), description: t("Amounts are hidden. Turning it off asks for the passphrase.") });
  };

  return (
    <>
      <Button
        variant="quiet"
        size="icon"
        data-discreet-toggle
        className={cn("shrink-0", discreet && "bg-fill-selected text-foreground")}
        aria-label={t("Discreet mode")}
        aria-pressed={discreet}
        tooltip={discreet ? t("Discreet mode is on: amounts are hidden") : t("Hide amounts (discreet mode)")}
        onClick={() => (discreet ? setAsking(true) : turnOn())}
      >
        {discreet ? <EyeSlashIcon aria-hidden="true" className="size-4 shrink-0" /> : <EyeIcon aria-hidden="true" className="size-4 shrink-0" />}
      </Button>
      <Dialog open={asking} onOpenChange={(open) => !open && setAsking(false)}>
        {asking ? <TurnOffDialog api={api} onClose={() => setAsking(false)} /> : null}
      </Dialog>
    </>
  );
}

function TurnOffDialog({ api, onClose }: { api: KleafDesktop; onClose: () => void }) {
  const { toast } = useToast();
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);

  const turnOff = async () => {
    setBusy(true);
    try {
      const reply = await api.checkPassphrase(passphrase);
      if (!succeeded(reply)) {
        toast({ title: t("Discreet mode stays on"), description: desktopErrorText(reply.body), variant: "destructive" });
        return;
      }
      dismissDiscreetNotice();
      setDiscreet(false);
      onClose();
      toast({ title: t("Discreet mode is off"), description: t("Amounts show again.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialogShell
      title={t("Turn off discreet mode")}
      description={t("Enter the business file's passphrase to show amounts again.")}
      contentClassName="sm:max-w-md"
    >
      <Field>
        <FieldLabel htmlFor="discreet-passphrase">{t("Passphrase")}</FieldLabel>
        <PasswordInput
          id="discreet-passphrase"
          autoComplete="off"
          autoFocus
          value={passphrase}
          onChange={(event) => setPassphrase(event.target.value)}
        />
      </Field>
      <FormDialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          <XIcon className="h-4 w-4" />
          {t("Cancel")}
        </Button>
        <Button onClick={() => void turnOff()} disabled={!passphrase} loading={busy}>
          <EyeIcon className="h-4 w-4" />
          {t("Show amounts")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}
