// What this computer remembers for the window: the preferences (theme, corners,
// language, formats, discreet mode, the master key) and the layout state
// (sidebar, calendar, schedule). One registry of keys, one encoding (JSON under
// "kleaf:<name>"), one parse per key, so every reader agrees on a value and a
// damaged one reads as the default. Shared by the boot script (src/boot.ts), the
// window's store (src/lib/preferences.ts) and the end-to-end tests. No imports
// beyond the language list: the boot script bundles this file on its own.
import { pickLanguage, type Language } from "./i18n-core";

type Parse<T> = (value: unknown) => T | undefined;

const oneOf =
  <const T extends string>(values: readonly T[]): Parse<T> =>
  (value) =>
    values.includes(value as T) ? (value as T) : undefined;
const text: Parse<string> = (value) => (typeof value === "string" && value ? value : undefined);
const flag: Parse<boolean> = (value) => (typeof value === "boolean" ? value : undefined);
const finite: Parse<number> = (value) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const texts: Parse<string[]> = (value) =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string") ? value : undefined;
const object = <T extends object>(value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as T) : undefined;

/** Each view's sizes, keeping only the numbers: an older or damaged entry reads as no size. */
const calendarLayouts: Parse<Record<string, CalendarLayout>> = (value) => {
  const views = object<Record<string, unknown>>(value);
  if (!views) return undefined;
  return Object.fromEntries(
    Object.entries(views).map(([view, sizes]) => {
      const { col, row } = object<Record<string, unknown>>(sizes) ?? {};
      return [view, { ...(finite(col) ? { col: finite(col) } : {}), ...(finite(row) ? { row: finite(row) } : {}) }];
    }),
  );
};

// Each choice list once, in the order its control offers it; the type and the parse come from it.
export const THEMES = ["light", "system", "dark"] as const;
export type ThemePreference = (typeof THEMES)[number];
const CORNERS = ["rounded", "sharp"] as const;
export type CornersPreference = (typeof CORNERS)[number];
export const MASTER_KEYS = ["control", "alt", "meta"] as const;
export type MasterKey = (typeof MASTER_KEYS)[number];
export const CALENDAR_VIEWS = ["dayGridMonth", "timeGridWeek", "timeGridDay", "listWeek"] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];
/** The day columns' width and the rows' height the owner dragged, in pixels, for one calendar view. */
export type CalendarLayout = { col?: number; row?: number };
/** The schedule's last state; its component checks each field against what it offers. */
export type AppointmentSchedulePreference = {
  view?: string;
  selectedStaffIds?: string[];
  weekStaffId?: string;
  interactionMode?: string;
  locationId?: string;
};

const definitions = {
  theme: { fallback: "light" as ThemePreference, parse: oneOf(THEMES) },
  corners: { fallback: "rounded" as CornersPreference, parse: oneOf(CORNERS) },
  /** null: follow the computer's language. */
  language: { fallback: null as Language | null, parse: (value: unknown) => (typeof value === "string" ? pickLanguage([value]) : undefined) },
  /** null: the computer's formats. */
  formatLocale: { fallback: null as string | null, parse: text },
  discreet: { fallback: false, parse: flag },
  // Alt/Option: no OS or browser collisions on any mapped key. Cmd and Ctrl work too,
  // with the Q/W tab letters shifted (src/lib/keyboard-macros.ts).
  masterKey: { fallback: "alt" as MasterKey, parse: oneOf(MASTER_KEYS) },
  sidebarCollapsed: { fallback: false, parse: flag },
  sidebarWidth: { fallback: 240, parse: finite },
  sidebarPins: { fallback: [] as string[], parse: texts },
  navClosedGroups: { fallback: [] as string[], parse: texts },
  calendarView: { fallback: "timeGridWeek" as CalendarView, parse: oneOf(CALENDAR_VIEWS) },
  calendarLayout: { fallback: {} as Record<string, CalendarLayout>, parse: calendarLayouts },
  appointmentSchedule: { fallback: {} as AppointmentSchedulePreference, parse: object<AppointmentSchedulePreference> },
};

export type PreferenceName = keyof typeof definitions;
export type PreferenceValue<Name extends PreferenceName> = (typeof definitions)[Name]["fallback"];
export const PREFERENCE_NAMES = Object.keys(definitions) as PreferenceName[];

/** The storage key a preference lives under. */
export const preferenceKey = (name: PreferenceName) => `kleaf:${name}`;

/** The stored value, or the default when there is none or it does not parse. */
export function readPreference<Name extends PreferenceName>(storage: Storage, name: Name): PreferenceValue<Name> {
  return parsePreference(name, storage.getItem(preferenceKey(name)));
}

/** A stored string as its value: what readPreference does after the read. */
export function parsePreference<Name extends PreferenceName>(name: Name, raw: string | null): PreferenceValue<Name> {
  const { fallback, parse } = definitions[name] as { fallback: PreferenceValue<Name>; parse: Parse<PreferenceValue<Name>> };
  if (raw === null) return fallback;
  try {
    return parse(JSON.parse(raw)) ?? fallback;
  } catch {
    return fallback; // written by hand or by an older build: the default holds
  }
}

/** Stores `value`; null or the default removes the key, so the default can change later. */
export function writePreference<Name extends PreferenceName>(storage: Storage, name: Name, value: PreferenceValue<Name>) {
  if (value === null || value === definitions[name].fallback) storage.removeItem(preferenceKey(name));
  else storage.setItem(preferenceKey(name), JSON.stringify(value));
}

/** The theme as the window paints it: "system" follows the computer. */
export const isDarkTheme = (theme: ThemePreference, computerIsDark: boolean) =>
  theme === "dark" || (theme === "system" && computerIsDark);

/** The interface language: the chosen one, else the computer's first that ships, else English. */
export const interfaceLanguage = (chosen: Language | null, computerLanguages: readonly string[]): Language =>
  pickLanguage([chosen, ...computerLanguages]);

/** The preferences `<html>` carries a mark for: a change of any of them re-applies the marks. */
export const DOCUMENT_PREFERENCES = ["theme", "corners", "language", "discreet"] as const satisfies readonly PreferenceName[];

type DocumentMarks = { dark: boolean; sharp: boolean; language: Language; discreet: boolean };

/**
 * The marks `<html>` carries, from the preferences (`read`) and the computer:
 * whether it is in dark mode and its languages, most preferred first (the
 * desktop shell's list, else the browser's in the dev web build).
 */
export const documentMarks = (
  read: <Name extends PreferenceName>(name: Name) => PreferenceValue<Name>,
  computer: { dark: boolean; languages: readonly string[] },
): DocumentMarks => ({
  dark: isDarkTheme(read("theme"), computer.dark),
  sharp: read("corners") === "sharp",
  language: interfaceLanguage(read("language"), computer.languages),
  discreet: read("discreet"),
});

/** The one writer of the preference marks on `<html>`: the theme, the corners, the language and discreet mode. */
export function applyPreferencesToDocument(root: HTMLElement, marks: DocumentMarks) {
  root.classList.toggle("dark", marks.dark);
  root.classList.toggle("sharp", marks.sharp);
  root.lang = marks.language;
  root.toggleAttribute("data-discreet", marks.discreet);
}
