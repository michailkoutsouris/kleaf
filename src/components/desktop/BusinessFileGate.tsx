// In the desktop app, nothing from the records renders until a business file
// is unlocked. The gate shows first-run setup (create a business file, then its
// recovery key) or the unlock screen. Lock reloads every window (main process),
// so the gate is also what a locked window shows.
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { ArrowLeft, ArrowRight, FolderOpen, Loader2, Plus, Unlock } from "@/components/ui/phosphor-icons";
import { Spinner } from "@/components/ui/spinner";
import { RecoveryKeyPrintout } from "./RecoveryKeyPrintout";
import {
  desktop,
  desktopErrorText,
  MIN_PASSPHRASE_LENGTH,
  type BusinessFileStatus,
  type KorvinDesktop,
} from "@/lib/desktop";
import { t } from "@/lib/i18n";


const fileName = (path: string) => path.split(/[\\/]/).pop()!.replace(/\.korvin$/, "");

function Screen({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  // index.html's splash is retired by the app shell, which a gate screen replaces.
  useEffect(() => document.getElementById("boot-loader")?.remove(), []);
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
        <CardContent className="space-y-4">{children}</CardContent>
      </Card>
    </main>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="text-sm font-medium text-destructive">
      {text}
    </p>
  ) : null;
}

function CreateScreen({
  api,
  onCreated,
  onBack,
}: {
  api: KorvinDesktop;
  onCreated: (recoveryKey: string) => void;
  onBack?: () => void;
}) {
  const [passphrase, setPassphrase] = useState("");
  const [repeated, setRepeated] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (passphrase.length < MIN_PASSPHRASE_LENGTH) return setError(t("Use at least 8 characters."));
    if (passphrase !== repeated) return setError(t("The passphrases do not match."));
    setError(null);
    setBusy(true);
    try {
      const reply = await api.create(passphrase);
      if (!reply) return; // the person cancelled the save dialog
      if (reply.status === 200) onCreated((reply.body as { recoveryKey: string }).recoveryKey);
      else setError(desktopErrorText(reply.body));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title={t("Create your business file")}
      description={t(
        "Your records are kept in one encrypted business file on this computer. Choose a passphrase to protect it: you need it each time you unlock LM Korvin.",
      )}
    >
      <form className="space-y-4" onSubmit={submit}>
        <Field>
          <FieldLabel htmlFor="new-passphrase">{t("Passphrase")}</FieldLabel>
          <PasswordInput
            id="new-passphrase"
            autoComplete="new-password"
            autoFocus
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="repeat-passphrase">{t("Repeat the passphrase")}</FieldLabel>
          <PasswordInput
            id="repeat-passphrase"
            autoComplete="new-password"
            value={repeated}
            onChange={(event) => setRepeated(event.target.value)}
          />
        </Field>
        <ErrorLine text={error} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          {t("Create business file")}
        </Button>
      </form>
      <div className="flex flex-wrap gap-2">
        {onBack ? (
          <Button variant="ghost" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
            {t("Back")}
          </Button>
        ) : null}
        <Button variant="ghost" onClick={() => void api.open()}>
          <FolderOpen className="h-4 w-4" />
          {t("Open an existing business file")}
        </Button>
      </div>
    </Screen>
  );
}

function RecoveryKeyScreen({ recoveryKey, onDone }: { recoveryKey: string; onDone: () => void }) {
  const [stored, setStored] = useState(false);
  return (
    <Screen title={t("Your recovery key")}>
      <RecoveryKeyPrintout recoveryKey={recoveryKey} stored={stored} onStoredChange={setStored} />
      <Button className="w-full print:hidden" disabled={!stored} onClick={onDone}>
        <ArrowRight className="h-4 w-4" />
        {t("Continue")}
      </Button>
    </Screen>
  );
}

function UnlockScreen({
  api,
  path,
  onUnlocked,
  onCreate,
}: {
  api: KorvinDesktop;
  path: string;
  onUnlocked: () => void;
  onCreate: () => void;
}) {
  const [useRecoveryKey, setUseRecoveryKey] = useState(false);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const reply = await api.unlock(useRecoveryKey ? { recoveryKey: secret } : { passphrase: secret });
      if (reply.status === 200) onUnlocked();
      else setError(desktopErrorText(reply.body));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={t("Unlock your business file")} description={fileName(path)}>
      <form className="space-y-4" onSubmit={submit}>
        <Field>
          <FieldLabel htmlFor="unlock-secret">{useRecoveryKey ? t("Recovery key") : t("Passphrase")}</FieldLabel>
          {useRecoveryKey ? (
            <Input
              id="unlock-secret"
              autoComplete="off"
              autoFocus
              className="font-mono"
              value={secret}
              onChange={(event) => setSecret(event.target.value)}
            />
          ) : (
            <PasswordInput
              id="unlock-secret"
              autoComplete="current-password"
              autoFocus
              value={secret}
              onChange={(event) => setSecret(event.target.value)}
            />
          )}
        </Field>
        <ErrorLine text={error} />
        <Button type="submit" className="w-full" disabled={busy || !secret}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlock className="h-4 w-4" />}
          {t("Unlock")}
        </Button>
      </form>
      <Button
        variant="link"
        className="px-0"
        onClick={() => {
          setUseRecoveryKey((value) => !value);
          setSecret("");
          setError(null);
        }}
      >
        {useRecoveryKey ? t("Use the passphrase instead") : t("Use the recovery key instead")}
      </Button>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={() => void api.open()}>
          <FolderOpen className="h-4 w-4" />
          {t("Open another business file")}
        </Button>
        <Button variant="ghost" onClick={onCreate}>
          <Plus className="h-4 w-4" />
          {t("Create a new business file")}
        </Button>
      </div>
    </Screen>
  );
}

function DesktopGate({ api, children }: { api: KorvinDesktop; children: ReactNode }) {
  const [status, setStatus] = useState<BusinessFileStatus | null>(null);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const refresh = useCallback(async () => setStatus((await api.status()).body), [api]);
  useEffect(() => {
    void refresh();
    return api.onStateChanged(() => void refresh());
  }, [api, refresh]);

  if (!status) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background">
        <Spinner className="size-6 text-muted-foreground" />
      </main>
    );
  }
  if (recoveryKey) {
    return (
      <RecoveryKeyScreen
        recoveryKey={recoveryKey}
        onDone={() => {
          // A new business file starts on the dashboard, whatever route the window had.
          window.history.replaceState(null, "", "/");
          setRecoveryKey(null);
          setCreating(false);
        }}
      />
    );
  }
  if (!status.path || creating) {
    return (
      <CreateScreen
        api={api}
        onBack={status.path ? () => setCreating(false) : undefined}
        onCreated={(key) => {
          setRecoveryKey(key);
          void refresh();
        }}
      />
    );
  }
  if (status.locked) {
    return <UnlockScreen api={api} path={status.path} onUnlocked={() => void refresh()} onCreate={() => setCreating(true)} />;
  }
  return <>{children}</>;
}

/** Outside the desktop app (the dev web build) there is no gate. */
export function BusinessFileGate({ children }: { children: ReactNode }) {
  return desktop ? <DesktopGate api={desktop}>{children}</DesktopGate> : <>{children}</>;
}
