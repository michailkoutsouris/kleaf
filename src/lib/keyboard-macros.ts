/**
 * Keyboard macro suite — shared model (master-modifier edition).
 *
 * A held MASTER modifier (default Alt / Option; Cmd or Ctrl selectable) reveals
 * the shortcut overlays and, while held, maps:
 *
 *   master + 1..9,0      → the Nth operations page (top→bottom, first module = 1)
 *   master + D / B       → Dashboard / B.R.O. Agent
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

export type MasterKey = "alt" | "meta" | "control";

export const MASTER_KEYS: MasterKey[] = ["alt", "meta", "control"];

/**
 * Alt/Option is the default: no OS/browser collisions on any mapped key. Cmd
 * and Ctrl work too, with the Q/W tab letters shifted (see above).
 */
export const DEFAULT_MASTER_KEY: MasterKey = "alt";

/** Device-level preference (a keyboard differs per machine), so localStorage. */
export const MASTER_KEY_STORAGE_KEY = "korvin_master_key";

const isMasterKey = (value: unknown): value is MasterKey =>
  value === "alt" || value === "meta" || value === "control";

export const readMasterKey = (): MasterKey => {
  if (typeof window === "undefined") {
    return DEFAULT_MASTER_KEY;
  }
  const stored = window.localStorage.getItem(MASTER_KEY_STORAGE_KEY);
  return isMasterKey(stored) ? stored : DEFAULT_MASTER_KEY;
};

export const writeMasterKey = (masterKey: MasterKey): void => {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(MASTER_KEY_STORAGE_KEY, masterKey);
};

/** The `event.key` a lone press of the master modifier reports. */
const MASTER_EVENT_KEY: Record<MasterKey, string> = {
  alt: "Alt",
  meta: "Meta",
  control: "Control",
};

/** True when this keydown/keyup IS the master modifier itself. */
export const isMasterKeyEvent = (
  masterKey: MasterKey,
  event: Pick<KeyboardEvent, "key">,
): boolean => event.key === MASTER_EVENT_KEY[masterKey];

/** True when the master modifier is held during this event. */
export const hasMasterModifier = (
  masterKey: MasterKey,
  event: Pick<KeyboardEvent, "altKey" | "metaKey" | "ctrlKey">,
): boolean => {
  if (masterKey === "alt") return event.altKey;
  if (masterKey === "meta") return event.metaKey;
  return event.ctrlKey;
};

/**
 * True when ONLY the master modifier is held (no other modifier of the trio,
 * no shift) — the exact gesture that fires a macro. Prevents e.g. Ctrl+Alt+1 or
 * Alt+Shift+1 from hijacking a real OS/browser combo.
 */
export const hasOnlyMasterModifier = (
  masterKey: MasterKey,
  event: Pick<KeyboardEvent, "altKey" | "metaKey" | "ctrlKey" | "shiftKey">,
): boolean => {
  if (!hasMasterModifier(masterKey, event) || event.shiftKey) {
    return false;
  }
  const others: MasterKey[] = MASTER_KEYS.filter((key) => key !== masterKey);
  return others.every((key) => !hasMasterModifier(key, event));
};

/** Full QWERTY top row — the Alt master uses all of it for page tabs. */
const TAB_LETTERS_FULL = [
  "Q",
  "W",
  "E",
  "R",
  "T",
  "Y",
  "U",
  "I",
  "O",
  "P",
] as const;

/**
 * Cmd/Ctrl masters skip Q and W: Cmd+Q quits the browser and Cmd/Ctrl+W closes
 * the tab, and those are OS/browser-reserved — a page cannot cancel them.
 */
const TAB_LETTERS_SAFE = TAB_LETTERS_FULL.slice(2);

/** The tab-shortcut letters for a given master key, left to right. */
export const tabLettersForMaster = (
  masterKey: MasterKey,
): readonly string[] =>
  masterKey === "alt" ? TAB_LETTERS_FULL : TAB_LETTERS_SAFE;

/** Map a page-tab code to its 0-based tab index for this master, or null. */
export const tabIndexFromCode = (
  masterKey: MasterKey,
  code: string,
): number | null => {
  const letters = tabLettersForMaster(masterKey);
  const index = letters.findIndex((letter) => code === `Key${letter}`);
  return index === -1 ? null : index;
};

/** The letter shown on a page tab's overlay for a tab index. */
export const tabLetterForIndex = (
  masterKey: MasterKey,
  index: number,
): string | null => {
  const letters = tabLettersForMaster(masterKey);
  return index >= 0 && index < letters.length ? letters[index] : null;
};

/** How many operations pages / page tabs can carry a shortcut. */
export const MAX_NAV_SHORTCUTS = 10;

/** The mnemonic letters for the two non-operations pages. */
export const DASHBOARD_KEY = "D";
export const BRO_KEY = "B";
const DASHBOARD_CODE = "KeyD";
const BRO_CODE = "KeyB";

/** Which fixed page a letter targets (Dashboard / B.R.O.), or null. */
export type PageLetterTarget = "dashboard" | "bro";

export const pageTargetFromCode = (code: string): PageLetterTarget | null => {
  if (code === DASHBOARD_CODE) return "dashboard";
  if (code === BRO_CODE) return "bro";
  return null;
};

/** master + Backspace = previous-page toggle (tap) / peek (hold). */
export const TOGGLE_CODE = "Backspace";

/** master + / = open the current table's collapsed search field. */
export const SEARCH_CODE = "Slash";
export const SEARCH_KEY_LABEL = "/";
/** Marks the control the search macro opens (the toolbar's Search button). */
export const SEARCH_TRIGGER_SELECTOR = '[data-korvin-search-trigger="true"]';

/** Holding the toggle past this long means "peek" — release snaps back. */
export const PEEK_HOLD_MS = 400;

/**
 * Map a number-row code to its 0-based operations-page index, or null.
 * Digit1→0 … Digit9→8, Digit0→9 (numpad equivalents accepted). Numbering starts
 * at the FIRST operations module (Dashboard/B.R.O. use their letters instead).
 */
export const navIndexFromCode = (code: string): number | null => {
  const match = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (!match) {
    return null;
  }
  const digit = Number(match[1]);
  return digit === 0 ? 9 : digit - 1;
};

/** The number-key label shown on the Nth operations page (the key to press). */
export const navKeyLabelForIndex = (index: number): string | null => {
  if (index < 0 || index >= MAX_NAV_SHORTCUTS) {
    return null;
  }
  return index === 9 ? "0" : String(index + 1);
};

/**
 * A text-entry target where a macro keypress must be ignored (so the user can
 * still type). Shared by the reveal gate, the action handler, and dialogs.
 */
export const isTextEntryElement = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    Boolean(target.closest('[contenteditable="true"]')) ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** True when a Radix modal (dialog/alertdialog/sheet) is currently open. */
export const isModalOpen = (): boolean =>
  typeof document !== "undefined" &&
  Boolean(
    document.querySelector(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
    ),
  );
