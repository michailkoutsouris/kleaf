// Settings → Business file security, in the desktop app only: change the
// passphrase, and, in the page's last section (BusinessFileKeys), issue a new
// recovery key and reveal the database key. Each asks
// for the secret again (device unlock never counts) and the local service
// rewraps only one slot of the key envelope, so each takes effect at once.
// On Linux with a real desktop keyring, "Remember on this computer" adds or
// removes the keyring slot.
import { useEffect, useState } from "react";

import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { CheckIcon, EyeIcon, KeyIcon, XIcon } from "@/components/ui/phosphor-icons";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import {
  desktop,
  desktopErrorText,
  MIN_PASSPHRASE_LENGTH,
  succeeded,
  type KeyringSettings,
  type KleafDesktop,
} from "@/lib/desktop";
import { t } from "@/lib/i18n";
import { RecoveryKeyPrintout } from "./RecoveryKeyPrintout";

type DialogName = "passphrase" | "recovery" | "reveal" | "remember";
type DialogProps = { api: KleafDesktop; onClose: () => void };

/** Outside the desktop app (the dev web build) there is no business file to protect. */
export function BusinessFileSecurity() {
  return desktop ? <BusinessFileSecuritySection api={desktop} /> : null;
}

/** The danger section: Settings mounts it last on the page. */
export function BusinessFileKeys() {
  return desktop ? <BusinessFileKeysSection api={desktop} /> : null;
}

// A danger action (a new recovery key, the database key) reads in the danger colour.
function SectionAction({
  icon,
  label,
  danger = false,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="outline"
      size="settings-action"
      className={danger ? "kleaf-dialog-danger-action" : undefined}
      onClick={onClick}
    >
      <SettingsButtonContent icon={icon} label={label} showLabelOnMobile />
    </Button>
  );
}

export function BusinessFileSecuritySection({ api }: { api: KleafDesktop }) {
  const { toast } = useToast();
  const [open, setOpen] = useState<DialogName | null>(null);
  const [keyring, setKeyring] = useState<KeyringSettings | null>(null);
  const onClose = () => setOpen(null);

  useEffect(() => {
    void api.keyringSettings().then((reply) => succeeded(reply) && setKeyring(reply.body));
  }, [api]);

  const forget = async () => {
    const reply = await api.forgetOnThisComputer();
    if (reply.status === 200) {
      setKeyring({ offered: true, on: false });
      toast({ title: t("Changes saved") });
    } else {
      toast({ title: t("Couldn't save changes"), description: desktopErrorText(reply.body), variant: "destructive" });
    }
  };

  return (
    <SettingsSection
      title={t("Business file security")}
      description={t("The passphrase and the recovery key protect your business file on this computer.")}
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Passphrase")}
          description={t(
            "Change the passphrase you unlock with. If you forgot it, the recovery key proves it's you.",
          )}
        >
          <SectionAction
            icon={<KeyIcon className="h-4 w-4" />}
            label={t("Change passphrase")}
            onClick={() => setOpen("passphrase")}
          />
        </SettingsRow>
        {keyring?.offered ? (
          <SettingsRow
            title={t("Remember on this computer")}
            description={t(
              "Unlock this business file without the passphrase when kleaf starts. Your desktop keyring keeps the key.",
            )}
          >
            <Switch
              aria-label={t("Remember on this computer")}
              checked={keyring.on}
              onCheckedChange={(on) => (on ? setOpen("remember") : void forget())}
            />
          </SettingsRow>
        ) : null}
      </SettingsPanel>

      {/* Each dialog mounts only while open, so nothing typed or shown outlives it. */}
      <Dialog open={open !== null} onOpenChange={(value) => !value && onClose()}>
        {open === "passphrase" ? <ChangePassphraseDialog api={api} onClose={onClose} /> : null}
        {open === "remember" ? (
          <RememberDialog api={api} onClose={onClose} onRemembered={() => setKeyring({ offered: true, on: true })} />
        ) : null}
      </Dialog>
    </SettingsSection>
  );
}

// Apart from the rest, as the page's last section: each replaces or exposes the key that opens the business file, and asks for the passphrase first.
export function BusinessFileKeysSection({ api }: { api: KleafDesktop }) {
  const [open, setOpen] = useState<Extract<DialogName, "recovery" | "reveal"> | null>(null);
  const onClose = () => setOpen(null);

  return (
    <SettingsSection
      title={t("Recovery key and database key")}
      description={t(
        "These change or show the keys that open your business file. Each asks for your passphrase first.",
      )}
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Recovery key")}
          description={t("Retire the old recovery key, for example if a printout was lost.")}
        >
          <SectionAction
            danger
            icon={<KeyIcon className="h-4 w-4" />}
            label={t("Issue new recovery key")}
            onClick={() => setOpen("recovery")}
          />
        </SettingsRow>
        <SettingsRow
          title={t("Database key (advanced)")}
          description={t("For opening your business file in standard SQLCipher tools.")}
        >
          <SectionAction
            danger
            icon={<EyeIcon className="h-4 w-4" />}
            label={t("Reveal database key")}
            onClick={() => setOpen("reveal")}
          />
        </SettingsRow>
      </SettingsPanel>

      {/* Each dialog mounts only while open, so nothing typed or shown outlives it. */}
      <Dialog open={open !== null} onOpenChange={(value) => !value && onClose()}>
        {open === "recovery" ? <NewRecoveryKeyDialog api={api} onClose={onClose} /> : null}
        {open === "reveal" ? <RevealKeyDialog api={api} onClose={onClose} /> : null}
      </Dialog>
    </SettingsSection>
  );
}

// A plain call, not a component: the footer marks its Cancel (Esc) only on a Button element.
function cancelButton({ onClose, busy, label = t("Cancel") }: { onClose: () => void; busy?: boolean; label?: string }) {
  return (
    <Button variant="outline" onClick={onClose} disabled={busy}>
      <XIcon className="h-4 w-4" />
      {label}
    </Button>
  );
}

function PassphraseField({
  id,
  label,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <PasswordInput
        id={id}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  );
}

function ChangePassphraseDialog({ api, onClose }: DialogProps) {
  const { toast } = useToast();
  const [useRecoveryKey, setUseRecoveryKey] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeated, setRepeated] = useState("");
  const [busy, setBusy] = useState(false);
  // The new passphrase is checked here, under its field; the current one only by the business file.
  const [errors, setErrors] = useState<{ next?: string; repeated?: string }>({});
  const fail = (description: string) =>
    toast({ title: t("Couldn't change the passphrase"), description, variant: "destructive" });

  const submit = async () => {
    const refused = {
      next: next.length < MIN_PASSPHRASE_LENGTH ? t("Use at least 8 characters.") : undefined,
      repeated:
        next.length >= MIN_PASSPHRASE_LENGTH && next !== repeated ? t("The passphrases do not match.") : undefined,
    };
    setErrors(refused);
    if (refused.next || refused.repeated) {
      document.getElementById(refused.next ? "next-passphrase" : "repeat-next-passphrase")?.focus();
      return;
    }
    setBusy(true);
    try {
      const reply = await api.changePassphrase(
        useRecoveryKey ? { recoveryKey: current } : { passphrase: current },
        next,
      );
      if (reply.status !== 200) return fail(desktopErrorText(reply.body));
      toast({
        title: t("Passphrase changed"),
        description: t(
          "Backups made before this change still open with the old passphrase or the recovery key. The next backup uses the new passphrase.",
        ),
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialogShell
      title={t("Change passphrase")}
      description={t("The change takes effect at once. Your records are not re-encrypted.")}
      contentClassName="sm:max-w-md"
    >
      <div className="space-y-4">
        <Field>
          <FieldLabel htmlFor="current-secret">
            {useRecoveryKey ? t("Recovery key") : t("Current passphrase")}
          </FieldLabel>
          {useRecoveryKey ? (
            <Input
              id="current-secret"
              autoComplete="off"
              className="font-mono"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
            />
          ) : (
            <PasswordInput
              id="current-secret"
              autoComplete="off"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
            />
          )}
          <Button
            variant="link"
            className="h-auto justify-start px-0"
            onClick={() => {
              setUseRecoveryKey((value) => !value);
              setCurrent("");
            }}
          >
            {useRecoveryKey ? t("Use the passphrase instead") : t("Use the recovery key instead")}
          </Button>
        </Field>
        <PassphraseField
          id="next-passphrase"
          label={t("New passphrase")}
          value={next}
          onChange={(value) => {
            setNext(value);
            setErrors({});
          }}
          error={errors.next}
        />
        <PassphraseField
          id="repeat-next-passphrase"
          label={t("Repeat the new passphrase")}
          value={repeated}
          onChange={(value) => {
            setRepeated(value);
            setErrors((current) => ({ ...current, repeated: undefined }));
          }}
          error={errors.repeated}
        />
      </div>
      <FormDialogFooter>
        {cancelButton({ onClose, busy })}
        <Button onClick={() => void submit()} disabled={!current || !next} loading={busy}>
          <CheckIcon className="h-4 w-4" />
          {t("Change passphrase")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}

function NewRecoveryKeyDialog({ api, onClose }: DialogProps) {
  const { toast } = useToast();
  const [passphrase, setPassphrase] = useState("");
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [stored, setStored] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async (call: () => Promise<{ status: number; body: unknown }>, done: (body: unknown) => void) => {
    setBusy(true);
    try {
      const reply = await call();
      if (reply.status === 200) return done(reply.body);
      toast({
        title: t("Couldn't issue a new recovery key"),
        description: desktopErrorText(reply.body),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const issue = () =>
    run(
      () => api.reissueRecoveryKey(passphrase),
      (body) => setRecoveryKey((body as { recoveryKey: string }).recoveryKey),
    );

  const confirm = () =>
    run(
      () => api.confirmRecoveryKey(recoveryKey!),
      () => {
        toast({
          title: t("New recovery key stored"),
          description: t(
            "Backups made before this change still open with the old recovery key or the passphrase. The next backup uses the new recovery key.",
          ),
        });
        onClose();
      },
    );

  if (!recoveryKey) {
    return (
      <FormDialogShell
        title={t("Issue new recovery key")}
        description={t("Once you confirm the new key, the old recovery key no longer opens your business file.")}
        contentClassName="sm:max-w-md"
      >
        <PassphraseField id="recovery-passphrase" label={t("Passphrase")} value={passphrase} onChange={setPassphrase} />
        <FormDialogFooter>
          {cancelButton({ onClose, busy })}
          <Button onClick={() => void issue()} disabled={!passphrase} loading={busy}>
            <KeyIcon className="h-4 w-4" />
            {t("Issue new recovery key")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    );
  }

  return (
    <FormDialogShell
      confirmation
      title={t("Your new recovery key")}
      description={t("Until you confirm, your old recovery key keeps working.")}
      contentClassName="sm:max-w-md"
    >
      <RecoveryKeyPrintout recoveryKey={recoveryKey} stored={stored} onStoredChange={setStored} />
      <FormDialogFooter>
        {cancelButton({ onClose, busy })}
        <Button holdToConfirm onClick={() => void confirm()} disabled={!stored} loading={busy}>
          <CheckIcon className="h-4 w-4" />
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}

function RevealKeyDialog({ api, onClose }: DialogProps) {
  const { toast } = useToast();
  const [passphrase, setPassphrase] = useState("");
  // Held only in this dialog's state: never stored, never sent anywhere.
  const [databaseKey, setDatabaseKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reveal = async () => {
    setBusy(true);
    try {
      const reply = await api.revealKey(passphrase);
      if (succeeded(reply)) setDatabaseKey(reply.body.databaseKey);
      else
        toast({
          title: t("Couldn't reveal the key"),
          description: desktopErrorText(reply.body),
          variant: "destructive",
        });
    } finally {
      setBusy(false);
    }
  };

  const warning = (
    <p className="text-sm font-medium text-destructive">
      {t(
        "Anyone who has this key can read your business file without the passphrase. Changing the passphrase does not change this key.",
      )}
    </p>
  );

  if (!databaseKey) {
    return (
      <FormDialogShell title={t("Reveal database key")} contentClassName="sm:max-w-md">
        <div className="space-y-4">
          {warning}
          <PassphraseField id="reveal-passphrase" label={t("Passphrase")} value={passphrase} onChange={setPassphrase} />
        </div>
        <FormDialogFooter>
          {cancelButton({ onClose, busy })}
          <Button onClick={() => void reveal()} disabled={!passphrase} loading={busy}>
            <EyeIcon className="h-4 w-4" />
            {t("Reveal key")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    );
  }

  const literal = `x'${databaseKey}'`;
  return (
    <FormDialogShell title={t("Database key")} contentClassName="sm:max-w-lg">
      <div className="space-y-4">
        {warning}
        <p aria-label={t("Database key")} className="kleaf-secret-text text-sm">
          {literal}
        </p>
        <p className="text-sm text-muted-foreground">
          {t(
            "To open your business file in SQLCipher tools: lock kleaf, copy business.db out of the business file folder, open the copy, and run this before anything else. It uses the SQLCipher 4 settings, the default.",
          )}
        </p>
        <p className="kleaf-secret-text text-xs">{`PRAGMA key = "${literal}";`}</p>
      </div>
      <FormDialogFooter>
        {cancelButton({ onClose, label: t("Close") })}
      </FormDialogFooter>
    </FormDialogShell>
  );
}

function RememberDialog({ api, onClose, onRemembered }: DialogProps & { onRemembered: () => void }) {
  const { toast } = useToast();
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);

  const turnOn = async () => {
    setBusy(true);
    try {
      const reply = await api.rememberOnThisComputer(passphrase);
      if (reply.status !== 200) {
        return toast({
          title: t("Couldn't save changes"),
          description: desktopErrorText(reply.body),
          variant: "destructive",
        });
      }
      onRemembered();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialogShell title={t("Remember on this computer")} contentClassName="sm:max-w-md">
      <div className="space-y-4">
        <p className="text-sm font-medium text-destructive">
          {t(
            "This is a convenience that trades some protection for speed. Your desktop keyring keeps the key, so anyone who can use this desktop session, and any program you run, can open this business file without the passphrase. Leave it off on shared or untrusted computers.",
          )}
        </p>
        <p className="text-sm text-muted-foreground">
          {t(
            "kleaf uses the keyring only when it starts. After a lock, it asks for the passphrase. Backups still open only with the passphrase or the recovery key.",
          )}
        </p>
        <PassphraseField id="remember-passphrase" label={t("Passphrase")} value={passphrase} onChange={setPassphrase} />
      </div>
      <FormDialogFooter>
        {cancelButton({ onClose, busy })}
        <Button onClick={() => void turnOn()} disabled={!passphrase} loading={busy}>
          <CheckIcon className="h-4 w-4" />
          {t("Turn on")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}
