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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { MemoryRouter } from "react-router-dom";

import BrandLogo from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CurrencySelect } from "@/components/ui/currency-select";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { WarningCircleIcon, ArrowLeftIcon, ArrowRightIcon, FolderOpenIcon, LockIcon, PlusIcon, ArrowCounterClockwiseIcon, LockOpenIcon } from "@/components/ui/phosphor-icons";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { StepProgress } from "@/components/ui/steps";
import { hasTrafficLights, useWindowState, WindowControls } from "./WindowControls";
import { GateBackdrop, motionMs, prefersReducedMotion } from "./UnlockPattern";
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
  type KleafDesktop,
} from "@/lib/desktop";
import { LANGUAGES, t, useLanguage, type Language } from "@/lib/i18n";
import { useUserPreferencesSync } from "@/context/UserPreferencesSyncContext";
import { SunIcon, MoonIcon, MonitorIcon, GlobeIcon } from "@/components/ui/phosphor-icons";

const fileName = (path: string) =>
  path
    .split(/[\\/]/)
    .pop()!
    .replace(/\.kleaf$/, "");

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
    "kleaf is open source. Inspect it, change it, or just get on with your invoices.",
    "Invoices first, source code later",
  ],
] as const;
const SETUP_STEPS = introPages.length + 4;

const FileActions = createContext<{ open(): void; create(): void; restore(): void } | null>(null);

const themes = ["light", "system", "dark"] as const;
const themeIcons = { light: SunIcon, system: MonitorIcon, dark: MoonIcon };
const themeLabels = { light: "Light mode", system: "System theme", dark: "Dark mode" };
const languages = Object.keys(LANGUAGES) as Language[];

// ── The stage ────────────────────────────────────────────────────────────
// One bar, one backdrop and one panel stay mounted for the gate's whole life;
// each screen only supplies the panel's content. That is what lets a step
// change be a single move instead of a remount:
//
// - the content that leaves is kept as a picture (a clone, inert) and slides
//   out toward where it came from, while the new content slides in after it,
//   its parts a beat apart (forward steps move left, going back moves right);
// - the panel glides from its old height to its new one;
// - the backdrop flips to the new screen's tiles in a ripple from the panel.
//
// Opening onto the app is the last such move (GateScreens): the gate stays
// over the app for one scene, sinks its panel and dissolves.

type ScreenMeta = { pattern: number; step?: number; back: boolean };
type Departed = {
  picture: HTMLElement;
  box: { left: number; top: number; width: number; height: number };
  panelHeight: number;
  step?: number;
  at: number;
};

const Stage = createContext<{
  /** What the bar and the backdrop need to know about the screen showing. */
  present(meta: ScreenMeta, onBack: (() => void) | undefined): void;
  arrive(content: HTMLElement, step: number | undefined): void;
  depart(content: HTMLElement, step: number | undefined): void;
} | null>(null);

/** The screens whose forms are tallest keep three rows of the grid, so typing an error never resizes the panel. */
const TALL_SCREENS = new Set([1, 2, 3, 6]);
/** How far content travels sideways between steps, in px. */
const STEP_TRAVEL = 24;

function GateStage({
  ready,
  leaving,
  onLeft,
  children,
}: {
  /** The first screen is known: the gate may show itself. */
  ready: boolean;
  /** The business file is open: the gate is on its way out, over the app. */
  leaving: boolean;
  onLeft: () => void;
  children: ReactNode;
}) {
  const { theme, setThemePreference, setLanguagePreference, language } = useUserPreferencesSync();
  const ThemeIcon = themeIcons[theme];
  const nextTheme = themes[(themes.indexOf(theme) + 1) % themes.length];
  const themeLabel = `${t(themeLabels[theme])} → ${t(themeLabels[nextTheme])}`;
  const languageLabel = `${t("Language")} · ${LANGUAGES[language].name}`;
  const trafficLights = hasTrafficLights(desktop, useWindowState());

  const [meta, setMeta] = useState<ScreenMeta>({ pattern: 0, back: false });
  const [direction, setDirection] = useState<1 | -1>(1);
  const panel = useRef<HTMLElement>(null);
  const onBack = useRef<(() => void) | undefined>();
  const departed = useRef<Departed | null>(null);

  // index.html's splash covers the window until the first screen is known.
  useEffect(() => {
    if (ready) document.getElementById("boot-loader")?.remove();
  }, [ready]);

  // The leave animation ends the scene; the timer is for a window that never runs it.
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(onLeft, motionMs("--dur-scene", 480) + motionMs("--dur-slow", 320) + 400);
    return () => window.clearTimeout(timer);
  }, [leaving, onLeft]);

  const stage = useRef({
    present(next: ScreenMeta, back: (() => void) | undefined) {
      onBack.current = back;
      setMeta((current) =>
        current.pattern === next.pattern && current.step === next.step && current.back === next.back
          ? current
          : next,
      );
    },
    depart(content: HTMLElement, step: number | undefined) {
      const frame = panel.current;
      if (!frame) return;
      const picture = content.cloneNode(true) as HTMLElement;
      picture.classList.add("kleaf-gate-picture");
      picture.setAttribute("aria-hidden", "true");
      picture.setAttribute("inert", "");
      picture.removeAttribute("data-rows");
      for (const node of picture.querySelectorAll("[id], [name], [for], [autofocus]")) {
        for (const attribute of ["id", "name", "for", "autofocus"]) node.removeAttribute(attribute);
      }
      departed.current = {
        picture,
        box: { left: content.offsetLeft, top: content.offsetTop, width: content.offsetWidth, height: content.offsetHeight },
        panelHeight: frame.getBoundingClientRect().height,
        step,
        at: performance.now(),
      };
    },
    arrive(content: HTMLElement, step: number | undefined) {
      const frame = panel.current;
      const from = departed.current;
      departed.current = null;
      // Nothing left just now (the first screen): the content only rises into place (gate.css).
      if (!frame || !from || performance.now() - from.at > 250) return;
      const back = step !== undefined && from.step !== undefined && step < from.step;
      setDirection(back ? -1 : 1);
      if (prefersReducedMotion() || typeof frame.animate !== "function") return;
      const travel = back ? -STEP_TRAVEL : STEP_TRAVEL;
      const style = getComputedStyle(document.documentElement);
      const easing = (token: string, fallback: string) => style.getPropertyValue(token).trim() || fallback;

      // What left slides out the way the flow is moving and is gone.
      const { picture, box } = from;
      picture.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
      frame.append(picture);
      const drop = () => picture.remove();
      picture
        .animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translate3d(${-travel}px, 0, 0)` }], {
          duration: motionMs("--dur-fast", 150),
          easing: easing("--ease-in", "ease-in"),
          fill: "forwards",
        })
        .finished.then(drop, drop);

      // The panel glides to its new height (the picture is out of the flow, so this is the new content's).
      const height = frame.getBoundingClientRect().height;
      if (Math.abs(height - from.panelHeight) > 1) {
        frame.animate([{ height: `${from.panelHeight}px` }, { height: `${height}px` }], {
          duration: motionMs("--dur-slow", 320),
          easing: easing("--ease-in-out", "ease-in-out"),
        });
      }
      // The new content comes in from the other side (gate.css staggers its parts).
      content.style.setProperty("--gate-from", `${travel}px`);
    },
  }).current;

  // A plain text link, by the owner's choice: a button's hover fill would reach past the step bar.
  const back = (
    <button type="button" className="kleaf-gate-link" onClick={() => onBack.current?.()}>
      <ArrowLeftIcon aria-hidden="true" className="size-3" />
      {t("Back")}
    </button>
  );

  return (
    <main
      className="kleaf-gate"
      data-ready={ready || undefined}
      data-leaving={leaving || undefined}
      aria-hidden={leaving || undefined}
      {...(leaving ? { inert: "" } : null)}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) onLeft();
      }}
    >
      <div className="kleaf-gate-bar kleaf-drag" data-traffic-lights={trafficLights || undefined}>
        <BrandLogo className="h-4 shrink-0" />
        <div className="kleaf-no-drag kleaf-gate-tools">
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
                <GlobeIcon aria-hidden="true" />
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
      <div className="kleaf-gate-frame" data-backdrop="geometry" data-pattern={meta.pattern}>
        <GateBackdrop pattern={meta.pattern} direction={direction} active={ready} />
        <div className="kleaf-gate-stage">
          <section ref={panel} className="kleaf-unlock-panel">
            {/* Back is always here, at the end of the panel's top row: beside the step count in setup, alone elsewhere. */}
            {meta.step ? (
              <StepProgress className="kleaf-gate-steps" step={meta.step} total={SETUP_STEPS} action={meta.back ? back : null} />
            ) : meta.back ? (
              <div className="kleaf-gate-toprow">{back}</div>
            ) : null}
            <Stage.Provider value={stage}>{children}</Stage.Provider>
          </section>
        </div>
      </div>
    </main>
  );
}

type ScreenProps = {
  title: string;
  description?: ReactNode;
  /** The business file this screen is about, shown at the top of the card. */
  fileLabel?: string;
  pattern?: number;
  onBack?: () => void;
  /** The step of first-run setup this screen is, from 1. */
  step?: number;
  primaryAction?: ReactNode;
  /** The screen's way past its primary action (Not now), under it, with the line that says what skipping means. */
  secondaryAction?: { label: string; hint?: string; onClick: () => void };
  /** The other ways in that make sense from this screen, as quiet links at the panel's foot. */
  ways?: readonly Way[];
  busy?: boolean;
  children?: ReactNode;
};

type Way = "open" | "openAnother" | "create" | "restore";
const WAY_LABELS: Record<Way, string> = {
  open: "Open your business file",
  openAnother: "Open another business file",
  create: "Create a new business file",
  restore: "Restore a backup",
};
/** From setup: there may be a business file or a backup already. From a business file: any other way in. */
const WAYS_FROM_SETUP = ["open", "restore"] as const;
const WAYS_FROM_A_FILE = ["openAnother", "create", "restore"] as const;

/** A gate screen: the panel's content. Each screen has its own pattern, so a new pattern is a new screen arriving. */
function Screen(props: ScreenProps) {
  return <ScreenContent key={props.pattern ?? props.step ?? 0} {...props} />;
}

function ScreenContent({
  title,
  description,
  fileLabel,
  pattern,
  onBack,
  step,
  primaryAction,
  secondaryAction,
  ways = [],
  busy,
  children,
}: ScreenProps) {
  const stage = useContext(Stage);
  const actions = useContext(FileActions);
  const content = useRef<HTMLDivElement>(null);
  const id = pattern ?? step ?? 0;

  // Once per screen (Screen keys this component): play in over whatever just left, and leave a picture behind.
  useLayoutEffect(() => {
    const node = content.current;
    if (!stage || !node) return;
    stage.arrive(node, step);
    return () => stage.depart(node, step);
  }, [stage, step]);
  useLayoutEffect(() => stage?.present({ pattern: id, step, back: Boolean(onBack) }, onBack));
  const go = (way: Way) => (way === "create" ? actions?.create : way === "restore" ? actions?.restore : actions?.open);

  return (
    <div ref={content} className="kleaf-gate-content" data-rows={TALL_SCREENS.has(id) ? 3 : 2}>
      <div className="kleaf-gate-fields">
        <header className="space-y-2 text-center">
          <h1 className="kleaf-unlock-title">{title}</h1>
          {description ? <p className="text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
        </header>
        {fileLabel ? (
          <p className="kleaf-gate-file">
            <LockIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 break-words">{fileLabel}</span>
          </p>
        ) : null}
        {children}
      </div>
      {primaryAction}
      {secondaryAction ? (
        <div className="kleaf-gate-skip">
          <Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={secondaryAction.onClick}>
            {secondaryAction.label}
          </Button>
          {secondaryAction.hint ? <p>{secondaryAction.hint}</p> : null}
        </div>
      ) : null}
      {actions && ways.length > 0 ? (
        <div className="kleaf-gate-ways">
          {ways.map((way) => (
            <button key={way} type="button" className="kleaf-gate-link" disabled={busy} onClick={go(way)}>
              {t(WAY_LABELS[way])}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  return text ? (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-md border border-destructive/25 bg-destructive/[0.06] px-3 py-2 text-[0.8125rem] font-medium leading-snug text-destructive"
    >
      <WarningCircleIcon className="mt-px h-4 w-4 shrink-0" />
      <span>{text}</span>
    </p>
  ) : null;
}

/** Why a business file can't be used by this version, by error code. Nothing in the file was changed. */
const FILE_PROBLEMS: Record<string, string> = {
  BUSINESS_FILE_DAMAGED: "This business file is damaged",
  BUSINESS_FILE_TOO_NEW: "This business file needs a newer kleaf",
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
      ways={WAYS_FROM_A_FILE}
      pattern={5}
      primaryAction={
        problem.code === "BUSINESS_FILE_UPGRADE_FAILED" && onRetry ? (
          <Button className="w-full" onClick={onRetry}>
            <ArrowLeftIcon className="h-4 w-4" />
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
  api: KleafDesktop;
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
        ways={WAYS_FROM_SETUP}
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
            {t(action)} <ArrowRightIcon className="h-4 w-4" />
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
        ways={WAYS_FROM_SETUP}
        pattern={1}
        step={introPages.length + 1}
        primaryAction={
          <Button type="submit" form="gate-form" className="w-full">
            <ArrowRightIcon className="h-4 w-4" />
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
        "Your records are kept in one encrypted business file on this computer. Choose a passphrase to protect it: you need it each time you unlock kleaf.",
      )}
      onBack={() => {
        setError(null);
        setStep("country");
      }}
      busy={busy}
      ways={WAYS_FROM_SETUP}
      pattern={2}
      step={introPages.length + 2}
      primaryAction={
        <Button type="submit" form="gate-form" className="w-full" loading={busy} loadingLabel={t("Creating business file…")}>
          <PlusIcon className="h-4 w-4" />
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
      <div className="kleaf-field-label-row flex flex-wrap items-baseline justify-between gap-x-3">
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
  api: KleafDesktop;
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
      onBack={busy ? undefined : onBack}
      busy={busy}
      pattern={6}
      primaryAction={
        <Button type="submit" form="gate-form" className="w-full" disabled={!secret || !backupName} loading={busy} loadingLabel={t("Restoring…")}>
          <ArrowCounterClockwiseIcon className="h-4 w-4" />
          {t("Restore")}
        </Button>
      }
    >
      <div className="space-y-2">
        <Button variant="outline" className="w-full" onClick={() => void choose()}>
          <FolderOpenIcon className="h-4 w-4" />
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
  api: KleafDesktop;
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
        "Each day you close kleaf, it writes an encrypted backup of your business file to this folder and keeps the last 14. Choose an external drive, a network drive or a folder your own cloud app syncs, so your records survive a broken disk.",
      )}
      secondaryAction={{ label: t("Not now"), hint: t("You can choose or change it later in Settings."), onClick: onDone }}
      busy={busy}
      pattern={restored ? 7 : 4}
      onBack={busy ? undefined : onBack}
      step={restored ? undefined : SETUP_STEPS}
      primaryAction={
        <Button className="w-full" loading={busy} loadingLabel={t("Choosing folder…")} onClick={() => void choose()}>
          <FolderOpenIcon className="h-4 w-4" />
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
          <ArrowRightIcon className="h-4 w-4" />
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
  api: KleafDesktop;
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
      ways={WAYS_FROM_A_FILE}
      busy={busy || keyringBusy}
      primaryAction={
        <Button type="submit" form="gate-form" className="w-full" disabled={keyringBusy || !secret} loading={busy} loadingLabel={t("Unlocking…")}>
          <LockOpenIcon className="h-4 w-4" />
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
            <LoadingSpinner className="size-4" />
            {t("Unlocking with your desktop keyring…")}
          </p>
        ) : null}
      </form>
    </Screen>
  );
}

export function DesktopGate({ api, children }: { api: KleafDesktop; children: ReactNode }) {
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

  /** The gate's screen, or null while the status loads; `open` when the business file is open and the app shows. */
  let content: ReactNode = null;
  let open = false;
  if (!status) {
    content = null;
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
    open = true;
  }

  // Opening onto the app: the gate that showed a screen stays over the app for one scene, its last
  // screen still in the panel, and leaves (gate.css); the app settles in beneath it. A window that
  // loads with the business file already open (a second window) never showed a screen, so it just opens.
  const lastScreen = useRef<ReactNode>(null);
  if (content) lastScreen.current = content;
  const [left, setLeft] = useState(false);
  if (!open && left) setLeft(false);
  const leaving = open && !left && lastScreen.current !== null;
  const doneLeaving = useCallback(() => setLeft(true), []);
  useLayoutEffect(() => {
    if (!leaving) return;
    document.documentElement.dataset.gateReveal = "";
    return () => {
      delete document.documentElement.dataset.gateReveal;
    };
  }, [leaving]);
  // Without a screen to leave from there is no gate to remove the splash: the app's shell does it.

  return (
    <>
      {open ? children : null}
      {!open || leaving ? (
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
          <GateStage ready={status !== null} leaving={leaving} onLeft={doneLeaving}>
            {open ? lastScreen.current : content}
          </GateStage>
        </FileActions.Provider>
      ) : null}
    </>
  );
}

/** Outside the desktop app (the dev web build) there is no gate. */
export function BusinessFileGate({ children }: { children: ReactNode }) {
  return desktop ? <DesktopGate api={desktop}>{children}</DesktopGate> : <>{children}</>;
}
