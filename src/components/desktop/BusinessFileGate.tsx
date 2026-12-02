// In the desktop app, nothing from the records renders until a business file
// is unlocked. The gate shows first-run setup (the business country, then
// create a business file, its recovery key and the backup folder), restoring a
// backup, or the unlock screen. Lock reloads every window (main process), so
// the gate is also what a locked window shows.
//
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { MemoryRouter } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CurrencySelect } from "@/components/ui/currency-select";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  FolderOpen,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Unlock,
} from "@/components/ui/phosphor-icons";
import { Spinner } from "@/components/ui/spinner";
import { StepProgress } from "@/components/ui/steps";
import { hasTrafficLights, useWindowState, WindowControls } from "./WindowControls";
import { OutgoingPattern, PatternTransitionProvider, UnlockPattern } from "./UnlockPattern";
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
import { LANGUAGES, t, useLanguage, type Language } from "@/lib/i18n";
import { useUserPreferencesSync } from "@/context/UserPreferencesSyncContext";
import { Sun, Moon, Monitor, Globe } from "@/components/ui/phosphor-icons";

const fileName = (path: string) =>
  path
    .split(/[\\/]/)
    .pop()!
    .replace(/\.korvin$/, "");

const introPages = [
  [
    "Your router can take the day off.",
    "Your records stay in an encrypted file on this computer. You can run your business offline.",
    "Give the router a break",
  ],
  [
    "Our signup queue is remarkably short.",
    "There is no account to create. Your passphrase unlocks your file right here.",
    "Skip my imaginary signup",
  ],
  [
    "Yes, you can read the source.",
    "LM Korvin is open source. Inspect it, change it, or just get on with your invoices.",
    "Invoices first, source code later",
  ],
] as const;
const SETUP_STEPS = introPages.length + 4;

const FileActions = createContext<{ open(): void; create(): void; restore(): void } | null>(null);

const themes = ["light", "system", "dark"] as const;
const themeIcons = { light: Sun, system: Monitor, dark: Moon };
const themeLabels = { light: "Light mode", system: "System theme", dark: "Dark mode" };
const languages = Object.keys(LANGUAGES) as Language[];

function GateFrame({
  pattern = 0,
  headerAction,
  busy,
  children,
}: {
  pattern?: number;
  headerAction?: ReactNode;
  busy?: boolean;
  children: ReactNode;
}) {
  const actions = useContext(FileActions);
  // index.html's splash is retired by the app shell, which a gate screen replaces.
  useEffect(() => document.getElementById("boot-loader")?.remove(), []);
  const { theme, setThemePreference, setLanguagePreference, language } = useUserPreferencesSync();
  const ThemeIcon = themeIcons[theme];
  const nextTheme = themes[(themes.indexOf(theme) + 1) % themes.length];
  const themeLabel = `${t(themeLabels[theme])} → ${t(themeLabels[nextTheme])}`;
  const languageLabel = `${t("Language")} · ${LANGUAGES[language].name}`;
  const trafficLights = hasTrafficLights(desktop, useWindowState());
  return (
    <main className="korvin-gate">
      <div className="korvin-gate-bar korvin-drag" data-traffic-lights={trafficLights || undefined}>
        <img src="/logo-light.svg" alt="LM Korvin" className="h-5 w-auto select-none dark:hidden" draggable={false} />
        <img
          src="/logo-dark.svg"
          alt="LM Korvin"
          className="hidden h-5 w-auto select-none dark:block"
          draggable={false}
        />
        <div className="korvin-no-drag korvin-gate-tools">
          {actions && (
            <div className="korvin-gate-ways">
              <SecondaryAction action="open" onClick={actions.open} disabled={busy} />
              <SecondaryAction action="create" onClick={actions.create} disabled={busy} />
              <SecondaryAction action="restore" onClick={actions.restore} disabled={busy} />
              {headerAction}
            </div>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={themeLabel}
            className="shrink-0 text-muted-foreground hover:text-foreground"
            onClick={() => void setThemePreference(nextTheme)}
          >
            <ThemeIcon aria-hidden="true" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon" aria-label={languageLabel}
                className="shrink-0 text-muted-foreground hover:text-foreground data-[state=open]:text-foreground">
                <Globe aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" aria-label={t("Language")}>
              <DropdownMenuRadioGroup value={language} onValueChange={value => void setLanguagePreference(value as Language)}>
                {languages.map(code => (
                  <DropdownMenuRadioItem key={code} value={code}>
                    <span lang={code}>{LANGUAGES[code].name}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <WindowControls />
      </div>
      <div key={pattern} className="korvin-gate-frame" data-backdrop="geometry" data-pattern={pattern}>
        <UnlockPattern pattern={pattern} />
        <OutgoingPattern />
        <div className="korvin-gate-stage">{children}</div>
      </div>
    </main>
  );
}

function Screen({
  title,
  description,
  fileLabel,
  pattern,
  onBack,
  step,
  primaryAction,
  headerAction,
  busy,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** The business file this screen is about, shown at the top of the card. */
  fileLabel?: string;
  pattern?: number;
  onBack?: () => void;
  /** The step of first-run setup this screen is, from 1. */
  step?: number;
  primaryAction?: ReactNode;
  headerAction?: ReactNode;
  busy?: boolean;
  children?: ReactNode;
}) {
  return (
    <GateFrame pattern={pattern ?? step} headerAction={headerAction} busy={busy}>
      <section className="korvin-unlock-panel">
        <div className="korvin-gate-content gap-4">
          {step ? (
            <StepProgress
              step={step}
              total={SETUP_STEPS}
              action={
                onBack && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                    onClick={onBack}
                  >
                    <ArrowLeft className="size-3" />
                    {t("Back")}
                  </button>
                )
              }
            />
          ) : null}
          <div className="korvin-gate-fields">
            <header className="space-y-2 text-center">
              <h1 className="korvin-unlock-title !m-0">{title}</h1>
              {description ? <p className="text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
            </header>
            {fileLabel ? (
              <p className="flex items-center gap-2 rounded-md border border-border bg-secondary/50 px-3 py-2 text-sm font-medium text-card-foreground">
                <Lock className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 break-words">{fileLabel}</span>
              </p>
            ) : null}
            {children}
          </div>
          {primaryAction}
        </div>
      </section>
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

const secondaryActions = {
  open: ["Used Korvin before?", "Open your business file"],
  create: ["Starting a new business?", "Create a new business file"],
  restore: ["Have a backup?", "Restore a backup"],
  back: ["Changed your mind?", "Back"],
  skip: ["You can choose or change it later in Settings.", "Not now"],
} as const;

function SecondaryAction({
  action,
  onClick,
  disabled,
}: {
  action: keyof typeof secondaryActions;
  onClick: () => void;
  disabled?: boolean;
}) {
  const [prompt, label] = secondaryActions[action];
  const Icon = { open: FolderOpen, create: Plus, restore: RotateCcw, back: ArrowLeft, skip: ArrowRight }[action];
  return (
    <p>
      <span className="korvin-action-prompt">{t(prompt)} </span>
      <Button type="button" variant="ghost" onClick={onClick} disabled={disabled} aria-label={t(label)} title={t(label)}
        className="px-0 text-muted-foreground min-[1025px]:hover:bg-transparent max-[1024px]:hover:text-foreground hover:[&_span]:underline underline-offset-4">
        <Icon aria-hidden="true" />
        <span>{t(label)}</span>
      </Button>
    </p>
  );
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
function FileProblemScreen({ path, problem, onRetry }: { path: string; problem: DesktopError; onRetry?: () => void }) {
  return (
    <Screen
      title={t(FILE_PROBLEMS[problem.code!])}
      fileLabel={fileName(path)}
      pattern={5}
      primaryAction={
        problem.code === "BUSINESS_FILE_UPGRADE_FAILED" && onRetry ? (
          <Button className="w-full" onClick={onRetry}>
            <ArrowLeft className="h-4 w-4" />
            {t("Try again")}
          </Button>
        ) : null
      }
    >
      <ErrorLine text={desktopErrorText(problem)} />
    </Screen>
  );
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
  const [intro, setIntro] = useState<number | null>(0);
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

  if (intro !== null) {
    const [title, body, action] = introPages[intro];
    return (
      <Screen
        key={intro}
        title={t(title)}
        description={t(body)}
        pattern={8 + intro}
        step={intro + 1}
        onBack={intro > 0 ? () => setIntro(intro - 1) : onBack}
        primaryAction={
          <Button
            autoFocus
            onClick={() => {
              if (intro + 1 < introPages.length) setIntro(intro + 1);
              else {
                setIntro(null);
                setStep("country");
              }
            }}
          >
            {t(action)} <ArrowRight className="h-4 w-4" />
          </Button>
        }
      />
    );
  }

  if (step === "country") {
    return (
      <Screen
        title={t("Choose your business country")}
        description={t("Your business currency, taxes and document rules start from this country's preset.")}
        onBack={() => setIntro(introPages.length - 1)}
        pattern={1}
        step={introPages.length + 1}
        primaryAction={
          <Button type="submit" form="gate-form" className="w-full">
            <ArrowRight className="h-4 w-4" />
            {t("Continue")}
          </Button>
        }
      >
        <form id="gate-form" className="flex flex-col gap-4" onSubmit={next}>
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
        </form>
      </Screen>
    );
  }

  return (
    <Screen
      title={t("Create your business file")}
      description={t(
        "Your records are kept in one encrypted business file on this computer. Choose a passphrase to protect it: you need it each time you unlock LM Korvin.",
      )}
      onBack={() => {
        setError(null);
        setStep("country");
      }}
      busy={busy}
      pattern={2}
      step={introPages.length + 2}
      primaryAction={
        <Button type="submit" form="gate-form" className="w-full" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          {t("Create business file")}
        </Button>
      }
    >
      <form id="gate-form" className="flex flex-col gap-4" onSubmit={submit}>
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
      </form>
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
    <Field>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <FieldLabel htmlFor="unlock-secret">{useRecoveryKey ? t("Recovery key") : t("Passphrase")}</FieldLabel>
        <Button
          type="button"
          variant="link"
          className="h-auto whitespace-normal px-0 py-1 text-right text-xs"
          onClick={onToggle}
        >
          {useRecoveryKey ? t("Use the passphrase instead") : t("Use the recovery key instead")}
        </Button>
      </div>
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
      headerAction={<SecondaryAction action="back" onClick={onBack} disabled={busy} />}
      busy={busy}
      pattern={6}
      primaryAction={
        <Button type="submit" form="gate-form" className="w-full" disabled={busy || !secret || !backupName}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
          {t("Restore")}
        </Button>
      }
    >
      <div className="space-y-2">
        <Button variant="outline" className="w-full" onClick={() => void choose()}>
          <FolderOpen className="h-4 w-4" />
          {t("Choose backup file")}
        </Button>
        {backupName ? (
          <p className="break-all text-center text-[0.8125rem] text-muted-foreground">{backupName}</p>
        ) : null}
      </div>
      <form id="gate-form" className="flex flex-col gap-4" onSubmit={submit}>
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
      </form>
    </Screen>
  );
}

/** Setup's last step: where automatic backups go. It can be chosen later in Settings. */
function BackupFolderScreen({
  api,
  onDone,
  restored,
  onBack,
}: {
  api: KorvinDesktop;
  onDone: () => void;
  /** Reached by restoring a backup rather than as setup's last step. */
  restored: boolean;
  onBack?: () => void;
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
      headerAction={<SecondaryAction action="skip" disabled={busy} onClick={onDone} />}
      busy={busy}
      pattern={restored ? 7 : 4}
      onBack={busy ? undefined : onBack}
      step={restored ? undefined : SETUP_STEPS}
      primaryAction={
        <Button className="w-full" disabled={busy} onClick={() => void choose()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}
          {t("Choose backup folder")}
        </Button>
      }
    >
      <ErrorLine text={error} />
    </Screen>
  );
}

function RecoveryKeyScreen({ recoveryKey, onDone }: { recoveryKey: string; onDone: () => void }) {
  const [stored, setStored] = useState(false);
  return (
    <Screen
      title={t("Your recovery key")}
      busy={!stored}
      pattern={3}
      step={introPages.length + 3}
      primaryAction={
        <Button className="w-full print:hidden" disabled={!stored} onClick={onDone}>
          <ArrowRight className="h-4 w-4" />
          {t("Continue")}
        </Button>
      }
    >
      <RecoveryKeyPrintout recoveryKey={recoveryKey} stored={stored} onStoredChange={setStored} />
    </Screen>
  );
}

function UnlockScreen({
  api,
  path,
  tryKeyring,
  onUnlocked,
}: {
  api: KorvinDesktop;
  path: string;
  /** "Remember on this computer" is on: try the desktop keyring before asking for the passphrase. */
  tryKeyring: boolean;
  onUnlocked: () => void;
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
        path={path}
        problem={problem}
        onRetry={() => {
          setProblem(null);
          setError(null);
        }}
      />
    );
  }

  return (
    <Screen
      title={t("Unlock your business file")}
      fileLabel={fileName(path)}
      busy={busy || keyringBusy}
      primaryAction={
        <Button type="submit" form="gate-form" className="w-full" disabled={busy || keyringBusy || !secret}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlock className="h-4 w-4" />}
          {t("Unlock")}
        </Button>
      }
    >
      <form id="gate-form" className="flex flex-col gap-4" onSubmit={submit}>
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
      </form>
    </Screen>
  );
}

export function DesktopGate({ api, children }: { api: KorvinDesktop; children: ReactNode }) {
  return (
    <PatternTransitionProvider>
      <GateScreens api={api}>{children}</GateScreens>
    </PatternTransitionProvider>
  );
}

function GateScreens({ api, children }: { api: KorvinDesktop; children: ReactNode }) {
  useLanguage();
  const [status, setStatus] = useState<BusinessFileStatus | null>(null);
  const [creationAttempt, setCreationAttempt] = useState(0);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [screen, setScreen] = useState<"create" | "restore" | "backup-folder" | "restored-backup-folder" | null>(null);

  const refresh = useCallback(async () => setStatus((await api.status()).body), [api]);
  useEffect(() => {
    void refresh();
    return api.onStateChanged(() => void refresh());
  }, [api, refresh]);
  useEffect(() => onShowRestoreScreen(() => setScreen("restore")), []);

  let content: ReactNode;
  if (!status) {
    content = (
      <GateFrame>
        <Spinner className="size-6 text-muted-foreground" />
      </GateFrame>
    );
  } else if (recoveryKey && screen !== "backup-folder") {
    content = (
      <RecoveryKeyScreen
        recoveryKey={recoveryKey}
        onDone={() => {
          setScreen("backup-folder");
        }}
      />
    );
  } else if (screen === "backup-folder" || screen === "restored-backup-folder") {
    content = (
      <BackupFolderScreen
        api={api}
        onBack={recoveryKey ? () => setScreen(null) : undefined}
        restored={screen === "restored-backup-folder"}
        onDone={() => {
          setRecoveryKey(null);
          // A new business file starts on the dashboard, whatever route the window had.
          window.history.replaceState(null, "", "/");
          setScreen(null);
        }}
      />
    );
  } else if (screen === "restore") {
    content = (
      <RestoreScreen
        api={api}
        onBack={() => setScreen(null)}
        onRestored={() => {
          setScreen("restored-backup-folder");
          void refresh();
        }}
      />
    );
  } else if (!status.path || screen === "create") {
    content = (
      <CreateScreen
        key={creationAttempt}
        api={api}
        onBack={status.path ? () => setScreen(null) : undefined}
        onCreated={(key) => {
          setRecoveryKey(key);
          void refresh();
        }}
      />
    );
  } else if (status.problem) {
    content = <FileProblemScreen path={status.path} problem={status.problem} />;
  } else if (status.locked) {
    content = (
      <UnlockScreen
        api={api}
        path={status.path}
        tryKeyring={Boolean(status.keyringUnlock)}
        onUnlocked={() => void refresh()}
      />
    );
  } else {
    return (
      <>
        {children}
        <OutgoingPattern dashboard />
      </>
    );
  }

  return (
    <FileActions.Provider
      value={
        status
          ? {
              open: () => void api.open(),
              create: () => {
                setRecoveryKey(null);
                setCreationAttempt((attempt) => attempt + 1);
                setScreen("create");
              },
              restore: () => {
                setRecoveryKey(null);
                setScreen("restore");
              },
            }
          : null
      }
    >
      {content}
    </FileActions.Provider>
  );
}

/** Outside the desktop app (the dev web build) there is no gate. */
export function BusinessFileGate({ children }: { children: ReactNode }) {
  return desktop ? <DesktopGate api={desktop}>{children}</DesktopGate> : <>{children}</>;
}
