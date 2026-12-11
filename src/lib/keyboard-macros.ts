/**
 * The app's one keyboard layer: every global shortcut is matched here, by one
 * window listener (`installKeyboardLayer`, which `Layout` installs with the
 * shell's actions), with one rule for "the person is typing" and one for "a
 * dialog is open". Controls the shortcuts reach register a handle
 * (`registerSearchField`, `registerSearchOpener`, `registerTabBar`) instead of
 * being found by DOM attributes or clicked with synthetic events.
 *
 *   Ctrl/Cmd + K         → the command palette, from anywhere
 *   /                    → the search that is showing (the front dialog's, else the
 *                          page's); with none on a page, the command palette
 *
 * A held MASTER modifier (default Alt / Option; Cmd or Ctrl selectable) shows
 * the shortcut chips and, while held, maps:
 *
 *   master + 1..9,0      → the Nth operations page (top→bottom, first module = 1)
 *   master + D           → Dashboard
 *   master + /           → open the page's collapsed table search
 *   master + letter row  → the current page's tabs (left→right)
 *   master + Backspace   → previous page: tap toggles, hold peeks (release snaps back)
 *
 * Browser-reserved combos: Cmd+Q (quit), Cmd+W and Ctrl+W (close tab) can NEVER
 * be intercepted by a web page — no preventDefault stops them. So when the
 * master is Cmd or Ctrl the tab row SKIPS Q and W and starts at E; the overlay
 * chips always display each tab's actual letter, so the shift is self-evident.
 * Cmd/Ctrl+digits CAN be claimed via preventDefault (same technique Figma uses).
 *
 * IMPORTANT: mapped keys are matched on `event.code` (the physical key), never
 * `event.key`. On macOS, Option+<key> remaps `event.key` (Option+1 → "¡",
 * Option+q → "œ"), so `event.key` would break the mapping while `event.code`
 * ("Digit1", "KeyQ") stays stable across layouts.
 */
import { useSyncExternalStore } from "react";

import { desktop } from "@/lib/desktop";
import { DASHBOARD_PATH } from "@/lib/modules";

export type MasterKey = "alt" | "meta" | "control";

/** In the order the Preferences switch lists them. */
export const MASTER_KEYS: MasterKey[] = ["control", "alt", "meta"];

/**
 * Alt/Option is the default: no OS/browser collisions on any mapped key. Cmd
 * and Ctrl work too, with the Q/W tab letters shifted (see above).
 */
export const DEFAULT_MASTER_KEY: MasterKey = "alt";

/** Device-level preference (a keyboard differs per machine), so localStorage. */
export const MASTER_KEY_STORAGE_KEY = "kleaf_master_key";

const isMasterKey = (value: unknown): value is MasterKey =>
  value === "alt" || value === "meta" || value === "control";

const readMasterKey = (): MasterKey => {
  try {
    const stored = window.localStorage.getItem(MASTER_KEY_STORAGE_KEY);
    return isMasterKey(stored) ? stored : DEFAULT_MASTER_KEY;
  } catch {
    return DEFAULT_MASTER_KEY;
  }
};

// ── State: the master key and whether it is held ───────────────────────────

let masterKey: MasterKey = typeof window === "undefined" ? DEFAULT_MASTER_KEY : readMasterKey();
let held = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const setHeld = (next: boolean) => {
  if (held === next) return;
  held = next;
  changed();
};

const applyMasterKey = (next: MasterKey) => {
  masterKey = next;
  held = false;
  changed();
};

export const getMasterKey = (): MasterKey => masterKey;

export function setMasterKey(next: MasterKey) {
  try {
    window.localStorage.setItem(MASTER_KEY_STORAGE_KEY, next);
  } catch {
    // Storage refused: the choice holds until the window reloads.
  }
  applyMasterKey(next);
}

// Another window chose another master key.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === MASTER_KEY_STORAGE_KEY || event.key === null) applyMasterKey(readMasterKey());
  });
}

/** The configured master key; re-renders when it changes. */
export const useMasterKey = (): MasterKey => useSyncExternalStore(subscribe, getMasterKey);

/** True while the master key is held on its own where a shortcut can act. */
export const useMacroHeld = (): boolean => useSyncExternalStore(subscribe, () => held);

// ── Platform and labels ─────────────────────────────────────────────────────

type Platform = "mac" | "windows" | "linux";

/** The keyboard's platform: the desktop app says, the web dev build guesses from the browser. */
export function keyboardPlatform(): Platform {
  const platform = desktop?.windowChrome.platform;
  if (platform) return platform === "darwin" ? "mac" : platform === "win32" ? "windows" : "linux";
  if (typeof navigator === "undefined") return "linux";
  return /Mac/.test(navigator.platform) ? "mac" : /Win/.test(navigator.platform) ? "windows" : "linux";
}

/** How a master key is named: in full (a setting's label), short (its chip), and before a shortcut's key. */
type MasterKeyLabel = { name: string; short: string; prefix: string };

const LABELS: Record<MasterKey, Record<Platform, MasterKeyLabel>> = {
  control: {
    mac: { name: "Ctrl", short: "CTRL", prefix: "⌃" },
    windows: { name: "Ctrl", short: "CTRL", prefix: "Ctrl+" },
    linux: { name: "Ctrl", short: "CTRL", prefix: "Ctrl+" },
  },
  alt: {
    mac: { name: "Option", short: "OPT", prefix: "⌥" },
    windows: { name: "Alt", short: "ALT", prefix: "Alt+" },
    linux: { name: "Alt", short: "ALT", prefix: "Alt+" },
  },
  meta: {
    mac: { name: "Command", short: "CMD", prefix: "⌘" },
    windows: { name: "Super", short: "WIN", prefix: "Win+" },
    linux: { name: "Super", short: "SUPER", prefix: "Super+" },
  },
};

export const masterKeyLabel = (key: MasterKey, platform: Platform = keyboardPlatform()): MasterKeyLabel => LABELS[key][platform];

/**
 * While the master key is held: what a shortcut's chip prints for its key,
 * master key included ("⌥1" on a Mac, "Alt+1" elsewhere). Null while it is not held.
 */
export function useMacroLabel(): ((key: string) => string) | null {
  const key = useMasterKey();
  if (!useMacroHeld()) return null;
  const { prefix } = masterKeyLabel(key);
  return (shortcut) => `${prefix}${shortcut}`;
}

// ── Key matching ─────────────────────────────────────────────────────────────

/** The `event.key` a lone press of the master modifier reports. */
const MASTER_EVENT_KEY: Record<MasterKey, string> = {
  alt: "Alt",
  meta: "Meta",
  control: "Control",
};

/** True when this keydown/keyup IS the master modifier itself. */
const isMasterKeyEvent = (key: MasterKey, event: Pick<KeyboardEvent, "key">): boolean =>
  event.key === MASTER_EVENT_KEY[key];

/** True when the master modifier is held during this event. */
const hasMasterModifier = (key: MasterKey, event: Pick<KeyboardEvent, "altKey" | "metaKey" | "ctrlKey">): boolean =>
  key === "alt" ? event.altKey : key === "meta" ? event.metaKey : event.ctrlKey;

/**
 * True when ONLY the master modifier is held (no other modifier of the trio,
 * no shift) — the exact gesture that fires a macro. Prevents e.g. Ctrl+Alt+1 or
 * Alt+Shift+1 from hijacking a real OS/browser combo.
 */
export const hasOnlyMasterModifier = (
  key: MasterKey,
  event: Pick<KeyboardEvent, "altKey" | "metaKey" | "ctrlKey" | "shiftKey">,
): boolean =>
  hasMasterModifier(key, event) &&
  !event.shiftKey &&
  MASTER_KEYS.filter((other) => other !== key).every((other) => !hasMasterModifier(other, event));

/** Full QWERTY top row — the Alt master uses all of it for page tabs. */
const TAB_LETTERS_FULL = ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"] as const;

/**
 * Cmd/Ctrl masters skip Q and W: Cmd+Q quits the browser and Cmd/Ctrl+W closes
 * the tab, and those are OS/browser-reserved — a page cannot cancel them.
 */
const TAB_LETTERS_SAFE = TAB_LETTERS_FULL.slice(2);

/** The tab-shortcut letters for a given master key, left to right. */
export const tabLettersForMaster = (key: MasterKey): readonly string[] =>
  key === "alt" ? TAB_LETTERS_FULL : TAB_LETTERS_SAFE;

/** Map a page-tab code to its 0-based tab index for this master, or null. */
export const tabIndexFromCode = (key: MasterKey, code: string): number | null => {
  const index = tabLettersForMaster(key).findIndex((letter) => code === `Key${letter}`);
  return index === -1 ? null : index;
};

/** Dashboard has a dedicated mnemonic shortcut. */
const DASHBOARD_CODE = "KeyD";

/** master + Backspace = previous-page toggle (tap) / peek (hold). */
const TOGGLE_CODE = "Backspace";

/** master + / = open the current table's collapsed search field. */
const SEARCH_CODE = "Slash";

/** Holding the toggle past this long means "peek" — release snaps back. */
const PEEK_HOLD_MS = 400;

/**
 * Map a number-row code to its 0-based operations-page index, or null.
 * Digit1→0 … Digit9→8, Digit0→9 (numpad equivalents accepted). Numbering starts
 * at the FIRST operations module (the Dashboard uses its letter instead).
 */
export const navIndexFromCode = (code: string): number | null => {
  const match = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (!match) return null;
  const digit = Number(match[1]);
  return digit === 0 ? 9 : digit - 1;
};

// ── The typing and dialog rules ─────────────────────────────────────────────

/**
 * A text-entry target where a shortcut keypress must be ignored (so the user
 * can still type). The typing rule every global shortcut uses.
 */
export const isTextEntryElement = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    Boolean(target.closest('[contenteditable="true"]')) ||
    (target instanceof HTMLInputElement && !target.readOnly &&
      !["button", "checkbox", "color", "file", "radio", "range", "reset", "submit"].includes(target.type)) ||
    (target instanceof HTMLTextAreaElement && !target.readOnly) ||
    target instanceof HTMLSelectElement);

/** True when a Radix modal (dialog/alertdialog/sheet) is currently open. */
export const isModalOpen = (): boolean =>
  typeof document !== "undefined" &&
  Boolean(document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'));

/** The front dialog pane (the last dialog surface in the DOM), or null on a page. */
const frontDialog = (): HTMLElement | null =>
  Array.from(document.querySelectorAll<HTMLElement>(".kleaf-dialog-surface")).pop() ?? null;

/** Laid out and not hidden by a style: a control a shortcut may reach. */
const isShown = (element: HTMLElement | null): element is HTMLElement => {
  if (!element || element.getClientRects().length === 0) return false;
  const style = window.getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden";
};

// ── Controls the shortcuts reach ────────────────────────────────────────────

type SearchField = { element: () => HTMLInputElement | null; focus: () => void };
type SearchOpener = { element: () => HTMLElement | null; open: () => void };
type TabBar = { element: () => HTMLElement | null; select: (index: number) => boolean };

const searchFields = new Set<SearchField>();
const searchOpeners = new Set<SearchOpener>();
const tabBars = new Set<TabBar>();

const register = <T>(set: Set<T>, handle: T) => {
  set.add(handle);
  return () => {
    set.delete(handle);
  };
};

/** A search field "/" focuses (the page's search, or a dialog's). Returns what unregisters it. */
export const registerSearchField = (handle: SearchField) => register(searchFields, handle);
/** A collapsed search master + / opens (a table toolbar's Search button). */
export const registerSearchOpener = (handle: SearchOpener) => register(searchOpeners, handle);
/** A page's tab bar the master + letter row switches. */
export const registerTabBar = (handle: TabBar) => register(tabBars, handle);

/** "/": the search showing in the front dialog, else on the page. */
const focusSearch = (): "focused" | "none" | "dialog" => {
  const dialog = frontDialog();
  const field = Array.from(searchFields).find((one) => {
    const input = one.element();
    return isShown(input) && !input.disabled && !input.readOnly && (dialog ? dialog.contains(input) : true);
  });
  if (field) {
    field.focus();
    return "focused";
  }
  return dialog ? "dialog" : "none";
};

const switchTab = (index: number): boolean => {
  const bars = Array.from(tabBars);
  // Normally one page is mounted; if several, prefer a laid-out one, else the first.
  const bar = bars.find((one) => one.element()?.offsetParent != null) ?? bars[0];
  return bar ? bar.select(index) : false;
};

// ── The listener ────────────────────────────────────────────────────────────

/** What the shell does for a shortcut. */
export type KeyboardActions = {
  /** The operations pages master + 1..9,0 open, in sidebar order. */
  pages: () => string[];
  navigate: (path: string, options?: { replace?: boolean }) => void;
  currentPath: () => string;
  previousPath: () => string | null;
  openPalette: () => void;
  paletteOpen: () => boolean;
};

/** Installs the one keyboard listener; returns what removes it. */
export function installKeyboardLayer(actions: KeyboardActions): () => void {
  applyMasterKey(readMasterKey());
  // Whether any non-master key was pressed during this hold. A clean tap of a
  // lone Alt is suppressed so it does not focus the menu bar.
  let holdUsed = false;
  let peek: { origin: string; startedAt: number } | null = null;

  const release = () => {
    setHeld(false);
    holdUsed = false;
  };

  const settlePeek = (snapBack: boolean) => {
    const origin = peek?.origin;
    peek = null;
    if (snapBack && origin) actions.navigate(origin, { replace: true });
  };

  const trackHold = (event: KeyboardEvent) => {
    if (isMasterKeyEvent(masterKey, event)) {
      // Track the hold only where a mapped shortcut can act.
      if (hasOnlyMasterModifier(masterKey, event) && !isTextEntryElement(document.activeElement) && !isModalOpen()) {
        holdUsed = false;
        setHeld(true);
      }
      return;
    }
    if (!held) return;
    // The master modifier is no longer down: its keyup was missed.
    if (!hasMasterModifier(masterKey, event)) setHeld(false);
    else holdUsed = true;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    trackHold(event);

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      actions.openPalette();
      return;
    }

    if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (actions.paletteOpen() || isTextEntryElement(event.target)) return;
      const result = focusSearch();
      if (result === "dialog") return;
      event.preventDefault();
      if (result === "none") actions.openPalette();
      return;
    }

    if (event.repeat || !hasOnlyMasterModifier(masterKey, event)) return;
    if (isTextEntryElement(event.target) || isModalOpen()) return;

    const navIndex = navIndexFromCode(event.code);
    if (navIndex !== null) {
      const path = actions.pages()[navIndex];
      if (path) {
        event.preventDefault();
        actions.navigate(path);
      }
      return;
    }

    if (event.code === DASHBOARD_CODE) {
      event.preventDefault();
      actions.navigate(DASHBOARD_PATH);
      return;
    }

    if (event.code === SEARCH_CODE) {
      const opener = Array.from(searchOpeners).find((one) => isShown(one.element()));
      if (opener) {
        event.preventDefault();
        opener.open();
      }
      return;
    }

    const tabIndex = tabIndexFromCode(masterKey, event.code);
    if (tabIndex !== null && switchTab(tabIndex)) {
      event.preventDefault();
      return;
    }

    // Backspace toggle/peek: keydown jumps to the previous page at once; a
    // quick release keeps it (toggle), a long hold snaps back on release (peek).
    if (event.code === TOGGLE_CODE && !peek) {
      const previous = actions.previousPath();
      if (!previous) return;
      event.preventDefault();
      peek = { origin: actions.currentPath(), startedAt: Date.now() };
      actions.navigate(previous, { replace: true });
    }
  };

  const onKeyUp = (event: KeyboardEvent) => {
    if (event.code === TOGGLE_CODE && peek) {
      settlePeek(Date.now() - peek.startedAt >= PEEK_HOLD_MS);
      return;
    }
    if (!isMasterKeyEvent(masterKey, event)) return;
    // A same-named modifier may still be down (the other Alt): not a full release.
    if (hasMasterModifier(masterKey, event)) return;
    // Suppress the default of a lone master tap (Alt focusing the menu bar on
    // Windows/Linux) without touching real combos, which set holdUsed.
    if (masterKey === "alt" && !holdUsed) event.preventDefault();
    release();
  };

  // Focus loss: the keyups will never arrive, so the hold ends and a peek snaps back.
  const onBlur = () => {
    release();
    settlePeek(true);
  };

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", release);
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("visibilitychange", release);
    release();
  };
}
