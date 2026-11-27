// In the desktop app, nothing from the records renders until a business file
// is unlocked. The gate shows first-run setup (the business country, then
// create a business file, its recovery key and the backup folder), restoring a
// backup, or the unlock screen. Lock reloads every window (main process), so
// the gate is also what a locked window shows.
//
// Every gate screen is one layout (GateFrame): a landscape photograph in a
// dark rounded frame, the screen's title over it and its form in one card.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CurrencySelect } from "@/components/ui/currency-select";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertCircle, ArrowLeft, ArrowRight, FolderOpen, Loader2, Lock, Plus, RotateCcw, Unlock } from "@/components/ui/phosphor-icons";
import { Spinner } from "@/components/ui/spinner";
import { RecoveryKeyPrintout } from "./RecoveryKeyPrintout";
import { businessCountries } from "@/lib/business-countries";
import {
  desktop,
  desktopErrorText,
  MIN_PASSPHRASE_LENGTH,
  onShowRestoreScreen,
  succeeded,
  type BusinessFileStatus,
  type DesktopError,
  type KorvinDesktop,
} from "@/lib/desktop";
import { t } from "@/lib/i18n";

const fileName = (path: string) => path.split(/[\\/]/).pop()!.replace(/\.korvin$/, "");

/** The photograph behind a gate screen (public/backgrounds): setup, unlock, or restoring a backup. */
type Backdrop = "valley" | "lake" | "coast";

/** First-run setup's steps, in order. */
const SETUP_STEPS = 4;

/** The gate's layout: a dark window, the photograph in a rounded frame and the screen's content over it. */
function GateFrame({ backdrop, children }: { backdrop?: Backdrop; children: ReactNode }) {
  // index.html's splash is retired by the app shell, which a gate screen replaces.
  useEffect(() => document.getElementById("boot-loader")?.remove(), []);
  return (
    <main className="korvin-gate">
      <div className="korvin-gate-bar">
        <img src="/logo-dark.svg" alt="LM Korvin" className="h-5 w-auto select-none" draggable={false} />
      </div>
      <div className="korvin-gate-frame">
        {/* Decorative: served from the app bundle, like every asset. */}
        {backdrop ? <img key={backdrop} src={`/backgrounds/${backdrop}.jpg`} alt="" className="korvin-gate-photo" draggable={false} /> : null}
        <div className="korvin-gate-stage">{children}</div>
      </div>
    </main>
  );
}

function Screen({
  title,
  description,
  fileLabel,
  backdrop = "valley",
  step,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** The business file this screen is about, shown at the top of the card. */
  fileLabel?: string;
  backdrop?: Backdrop;
  /** The step of first-run setup this screen is, from 1. */
  step?: number;
  children: ReactNode;
}) {
  const stepLabel = step ? t("Step {{step}} of {{total}}").replace("{{step}}", String(step)).replace("{{total}}", String(SETUP_STEPS)) : null;
  return (
    <GateFrame backdrop={backdrop}>
      {/* Each gate screen is the whole page, so its title is the page's one level-1 heading. */}
      <h1 className="korvin-gate-title">{title}</h1>
      <Card className="korvin-gate-card rounded-xl border-white/10 shadow-xl">
        {stepLabel ? (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">{stepLabel}</p>
            <div className="flex gap-1" aria-hidden="true">
              {Array.from({ length: SETUP_STEPS }, (_, index) => (
                <span key={index} className={index < step! ? "h-1 flex-1 rounded-full bg-primary" : "h-1 flex-1 rounded-full bg-secondary"} />
              ))}
            </div>
          </div>
        ) : null}
        {fileLabel ? (
          <p className="flex items-center gap-2 rounded-md border border-border bg-secondary/50 px-3 py-2 text-sm font-medium text-card-foreground">
            <Lock className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 break-words">{fileLabel}</span>
          </p>
        ) : null}
        {description ? <p className="text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
        {children}
      </Card>
    </GateFrame>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  return text ? (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-md border border-destructive/25 bg-destructive/[0.06] px-3 py-2 text-[0.8125rem] font-medium leading-snug text-destructive"
    >
      <AlertCircle className="mt-px h-4 w-4 shrink-0" />
      <span>{text}</span>
    </p>
  ) : null;
}

/** The quieter ways out of a gate screen, under a hairline at the foot of its card. */
function OtherWays({ children }: { children: ReactNode }) {
  return <div className="korvin-gate-ways">{children}</div>;
}

/** Why a business file can't be used by this version, by error code. Nothing in the file was changed. */
const FILE_PROBLEMS: Record<string, string> = {
  BUSINESS_FILE_DAMAGED: "This business file is damaged",
  BUSINESS_FILE_TOO_NEW: "This business file needs a newer LM Korvin",
  BUSINESS_FILE_UPGRADE_FAILED: "This business file could not be upgraded",
};

const fileProblem = (body: unknown) => {
  const error = body as DesktopError | null;
  return error?.code && error.code in FILE_PROBLEMS ? error : null;
};

/** A damaged business file points to its backup; one from a newer version asks for an update. */
function FileProblemScreen({
  api,
  path,
  problem,
  onRestore,
  onCreate,
  onRetry,
}: {
  api: KorvinDesktop;
  path: string;
  problem: DesktopError;
  onRestore: () => void;
  onCreate: () => void;
  onRetry?: () => void;
}) {
  return (
    <Screen title={t(FILE_PROBLEMS[problem.code!])} fileLabel={fileName(path)} backdrop="lake">
      <ErrorLine text={desktopErrorText(problem)} />
      {problem.code === "BUSINESS_FILE_DAMAGED" ? (
        <Button className="w-full" onClick={onRestore}>
          <RotateCcw className="h-4 w-4" />
          {t("Restore a backup")}
        </Button>
      ) : null}
      {problem.code === "BUSINESS_FILE_UPGRADE_FAILED" && onRetry ? (
        <Button className="w-full" onClick={onRetry}>
          <ArrowLeft className="h-4 w-4" />
          {t("Try again")}
        </Button>
      ) : null}
      <OtherWays>
        <Button variant="ghost" onClick={() => void api.open()}>
          <FolderOpen className="h-4 w-4" />
          {t("Open another business file")}
        </Button>
        <Button variant="ghost" onClick={onCreate}>
          <Plus className="h-4 w-4" />
          {t("Create a new business file")}
        </Button>
      </OtherWays>
    </Screen>
  );
}

function CreateScreen({
  api,
  onCreated,
  onRestore,
  onBack,
}: {
  api: KorvinDesktop;
  onCreated: (recoveryKey: string) => void;
  onRestore: () => void;
  onBack?: () => void;
}) {
  const countries = useMemo(businessCountries, []);
  const [country, setCountry] = useState("");
  const [currency, setCurrency] = useState("");
  const [step, setStep] = useState<"country" | "passphrase">("country");
  const [passphrase, setPassphrase] = useState("");
  const [repeated, setRepeated] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A preset with no currency of its own (Other) leaves the business currency to the owner.
  const asksCurrency = countries.find((choice) => choice.code === country)?.currency === null;

  const next = (event: FormEvent) => {
    event.preventDefault();
    if (!country) return setError(t("Choose your business country."));
    if (asksCurrency && !currency) return setError(t("Choose your business currency."));
    setError(null);
    setStep("passphrase");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (passphrase.length < MIN_PASSPHRASE_LENGTH) return setError(t("Use at least 8 characters."));
    if (passphrase !== repeated) return setError(t("The passphrases do not match."));
    setError(null);
    setBusy(true);
    try {
      const reply = await api.create(passphrase, asksCurrency ? { country, currency } : { country });
      if (!reply) return; // the person cancelled the save dialog
      if (succeeded(reply)) onCreated(reply.body.recoveryKey);
      else setError(desktopErrorText(reply.body));
    } finally {
      setBusy(false);
    }
  };

  const otherWays = (back?: () => void) => (
    <OtherWays>
      {back ? (
        <Button variant="ghost" onClick={back}>
          <ArrowLeft className="h-4 w-4" />
          {t("Back")}
        </Button>
      ) : null}
      <Button variant="ghost" onClick={() => void api.open()}>
        <FolderOpen className="h-4 w-4" />
        {t("Open an existing business file")}
      </Button>
      <Button variant="ghost" onClick={onRestore}>
        <RotateCcw className="h-4 w-4" />
        {t("Restore a backup")}
      </Button>
    </OtherWays>
  );

  if (step === "country") {
    return (
      <Screen
        title={t("Choose your business country")}
        description={t("Your business currency, taxes and document rules start from this country's preset.")}
        step={1}
      >
        <form className="flex flex-col gap-4" onSubmit={next}>
          <Field>
            <FieldLabel>{t("Business country")}</FieldLabel>
            <Select
              value={country}
              onValueChange={(value) => {
                setCountry(value);
                setError(null);
              }}
            >
              <SelectTrigger autoFocus>
                <SelectValue placeholder={t("Select a country")} />
              </SelectTrigger>
              <SelectContent>
                {countries.map((choice) => (
                  <SelectItem key={choice.code} value={choice.code}>
                    {choice.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {asksCurrency ? (
            <Field>
              <FieldLabel htmlFor="business-currency">{t("Business currency")}</FieldLabel>
              {/* CurrencySelect closes on navigation, so it needs a router; the gate sits outside the app's. */}
              <MemoryRouter>
                <CurrencySelect
                  id="business-currency"
                  value={currency || undefined}
                  onValueChange={(value) => {
                    setCurrency(value);
                    setError(null);
                  }}
                />
              </MemoryRouter>
            </Field>
          ) : null}
          <ErrorLine text={error} />
          <Button type="submit" className="w-full">
            <ArrowRight className="h-4 w-4" />
            {t("Continue")}
          </Button>
        </form>
        {otherWays(onBack)}
      </Screen>
    );
  }

  return (
    <Screen
      title={t("Create your business file")}
      description={t(
        "Your records are kept in one encrypted business file on this computer. Choose a passphrase to protect it: you need it each time you unlock LM Korvin.",
      )}
      step={2}
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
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
      {otherWays(() => {
        setError(null);
        setStep("country");
      })}
    </Screen>
  );
}

/** The passphrase or recovery-key field, with the link that switches between them. */
function SecretField({
  useRecoveryKey,
  value,
  onChange,
  onToggle,
}: {
  useRecoveryKey: boolean;
  value: string;
  onChange: (value: string) => void;
  onToggle: () => void;
}) {
  return (
    <>
      <Field>
        <FieldLabel htmlFor="unlock-secret">{useRecoveryKey ? t("Recovery key") : t("Passphrase")}</FieldLabel>
        {useRecoveryKey ? (
          <Input
            id="unlock-secret"
            autoComplete="off"
            autoFocus
            className="font-mono"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : (
          <PasswordInput
            id="unlock-secret"
            autoComplete="current-password"
            autoFocus
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </Field>
      <Button type="button" variant="link" className="-mt-1 h-auto self-start px-0 py-0.5" onClick={onToggle}>
        {useRecoveryKey ? t("Use the passphrase instead") : t("Use the recovery key instead")}
      </Button>
    </>
  );
}

/** Restores a backup as a new business file; one the person already has is never changed. */
function RestoreScreen({
  api,
  onRestored,
  onBack,
}: {
  api: KorvinDesktop;
  onRestored: () => void;
  onBack: () => void;
}) {
  const [backupName, setBackupName] = useState<string | null>(null);
  const [useRecoveryKey, setUseRecoveryKey] = useState(false);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = async () => {
    const name = await api.chooseBackup();
    if (name) setBackupName(name);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const reply = await api.restore(useRecoveryKey ? { recoveryKey: secret } : { passphrase: secret });
      if (!reply) return; // the person cancelled the save dialog
      if (reply.status === 200) onRestored();
      else setError(desktopErrorText(reply.body));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title={t("Restore a backup")}
      description={t(
        "Restoring makes a new business file from a backup, at a place you choose. A business file you already have is never changed.",
      )}
      backdrop="coast"
    >
      <div className="space-y-2">
        <Button variant="outline" className="w-full" onClick={() => void choose()}>
          <FolderOpen className="h-4 w-4" />
          {t("Choose backup file")}
        </Button>
        {backupName ? <p className="break-all text-center text-[0.8125rem] text-muted-foreground">{backupName}</p> : null}
      </div>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <SecretField
          useRecoveryKey={useRecoveryKey}
          value={secret}
          onChange={setSecret}
          onToggle={() => {
            setUseRecoveryKey((value) => !value);
            setSecret("");
            setError(null);
          }}
        />
        <ErrorLine text={error} />
        <Button type="submit" className="w-full" disabled={busy || !secret || !backupName}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
          {t("Restore")}
        </Button>
      </form>
      <OtherWays>
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
          {t("Back")}
        </Button>
      </OtherWays>
    </Screen>
  );
}

/** Setup's last step: where automatic backups go. It can be chosen later in Settings. */
function BackupFolderScreen({
  api,
  onDone,
  restored,
}: {
  api: KorvinDesktop;
  onDone: () => void;
  /** Reached by restoring a backup rather than as setup's last step. */
  restored: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = async () => {
    setBusy(true);
    setError(null);
    try {
      const reply = await api.chooseBackupFolder();
      if (!reply) return; // the person cancelled the folder dialog
      if (reply.status === 200) onDone();
      else setError(desktopErrorText(reply.body));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title={t("Choose a backup folder")}
      description={t(
        "Each day you close LM Korvin, it writes an encrypted backup of your business file to this folder and keeps the last 14. Choose an external drive, a network drive or a folder your own cloud app syncs, so your records survive a broken disk.",
      )}
      backdrop={restored ? "coast" : "valley"}
      step={restored ? undefined : 4}
    >
      <ErrorLine text={error} />
      <div className="space-y-2">
        <Button className="w-full" disabled={busy} onClick={() => void choose()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}
          {t("Choose backup folder")}
        </Button>
        <Button variant="outline" className="w-full" disabled={busy} onClick={onDone}>
          <ArrowRight className="h-4 w-4" />
          {t("Not now")}
        </Button>
      </div>
      <p className="text-center text-[0.8125rem] text-muted-foreground">{t("You can choose or change it later in Settings.")}</p>
    </Screen>
  );
}

function RecoveryKeyScreen({ recoveryKey, onDone }: { recoveryKey: string; onDone: () => void }) {
  const [stored, setStored] = useState(false);
  return (
    <Screen title={t("Your recovery key")} step={3}>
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
  tryKeyring,
  onUnlocked,
  onCreate,
  onRestore,
}: {
  api: KorvinDesktop;
  path: string;
  /** "Remember on this computer" is on: try the desktop keyring before asking for the passphrase. */
  tryKeyring: boolean;
  onUnlocked: () => void;
  onCreate: () => void;
  onRestore: () => void;
}) {
  const [useRecoveryKey, setUseRecoveryKey] = useState(false);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<DesktopError | null>(null);
  const [busy, setBusy] = useState(false);
  const [keyringBusy, setKeyringBusy] = useState(tryKeyring);
  const triedKeyring = useRef(false);

  useEffect(() => {
    if (!tryKeyring || triedKeyring.current) return;
    triedKeyring.current = true;
    void api.unlockWithKeyring().then((reply) => {
      if (reply.status === 200) return onUnlocked();
      setProblem(fileProblem(reply.body));
      setError(`${desktopErrorText(reply.body)} ${t("Unlock with the passphrase or the recovery key.")}`);
      setKeyringBusy(false);
    });
  }, [api, tryKeyring, onUnlocked]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const reply = await api.unlock(useRecoveryKey ? { recoveryKey: secret } : { passphrase: secret });
      if (reply.status === 200) return onUnlocked();
      setProblem(fileProblem(reply.body));
      setError(desktopErrorText(reply.body));
    } finally {
      setBusy(false);
    }
  };

  if (problem) {
    return (
      <FileProblemScreen
        api={api}
        path={path}
        problem={problem}
        onRestore={onRestore}
        onCreate={onCreate}
        onRetry={() => {
          setProblem(null);
          setError(null);
        }}
      />
    );
  }

  return (
    <Screen title={t("Unlock your business file")} fileLabel={fileName(path)} backdrop="lake">
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <SecretField
          useRecoveryKey={useRecoveryKey}
          value={secret}
          onChange={setSecret}
          onToggle={() => {
            setUseRecoveryKey((value) => !value);
            setSecret("");
            setError(null);
          }}
        />
        <ErrorLine text={error} />
        {keyringBusy ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("Unlocking with your desktop keyring…")}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={busy || keyringBusy || !secret}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlock className="h-4 w-4" />}
          {t("Unlock")}
        </Button>
      </form>
      <OtherWays>
        <Button variant="ghost" onClick={() => void api.open()}>
          <FolderOpen className="h-4 w-4" />
          {t("Open another business file")}
        </Button>
        <Button variant="ghost" onClick={onCreate}>
          <Plus className="h-4 w-4" />
          {t("Create a new business file")}
        </Button>
      </OtherWays>
    </Screen>
  );
}

export function DesktopGate({ api, children }: { api: KorvinDesktop; children: ReactNode }) {
  const [status, setStatus] = useState<BusinessFileStatus | null>(null);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [screen, setScreen] = useState<"create" | "restore" | "backup-folder" | "restored-backup-folder" | null>(null);

  const refresh = useCallback(async () => setStatus((await api.status()).body), [api]);
  useEffect(() => {
    void refresh();
    return api.onStateChanged(() => void refresh());
  }, [api, refresh]);
  useEffect(() => onShowRestoreScreen(() => setScreen("restore")), []);

  if (!status) {
    return (
      <GateFrame>
        <Spinner className="size-6 text-white/70" />
      </GateFrame>
    );
  }
  if (recoveryKey) {
    return (
      <RecoveryKeyScreen
        recoveryKey={recoveryKey}
        onDone={() => {
          setRecoveryKey(null);
          setScreen("backup-folder");
        }}
      />
    );
  }
  if (screen === "backup-folder" || screen === "restored-backup-folder") {
    return (
      <BackupFolderScreen
        api={api}
        restored={screen === "restored-backup-folder"}
        onDone={() => {
          // A new business file starts on the dashboard, whatever route the window had.
          window.history.replaceState(null, "", "/");
          setScreen(null);
        }}
      />
    );
  }
  if (screen === "restore") {
    return (
      <RestoreScreen
        api={api}
        onBack={() => setScreen(null)}
        onRestored={() => {
          setScreen("restored-backup-folder");
          void refresh();
        }}
      />
    );
  }
  if (!status.path || screen === "create") {
    return (
      <CreateScreen
        api={api}
        onBack={status.path ? () => setScreen(null) : undefined}
        onRestore={() => setScreen("restore")}
        onCreated={(key) => {
          setRecoveryKey(key);
          void refresh();
        }}
      />
    );
  }
  if (status.problem) {
    return (
      <FileProblemScreen
        api={api}
        path={status.path}
        problem={status.problem}
        onRestore={() => setScreen("restore")}
        onCreate={() => setScreen("create")}
      />
    );
  }
  if (status.locked) {
    return (
      <UnlockScreen
        api={api}
        path={status.path}
        tryKeyring={Boolean(status.keyringUnlock)}
        onUnlocked={() => void refresh()}
        onCreate={() => setScreen("create")}
        onRestore={() => setScreen("restore")}
      />
    );
  }
  return <>{children}</>;
}

/** Outside the desktop app (the dev web build) there is no gate. */
export function BusinessFileGate({ children }: { children: ReactNode }) {
  return desktop ? <DesktopGate api={desktop}>{children}</DesktopGate> : <>{children}</>;
}
