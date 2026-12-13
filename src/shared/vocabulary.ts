// How the domain's enums are declared once, for the window and the local
// service alike: the values in list order, each one's label (an English
// translation key) and its tone. The service validates with `values`; the
// window wraps a definition in defineVocabulary (lib/vocabulary.ts) for its
// labels, badges, selects and filters.

/**
 * What a colour means: a status, never a module. `info` is the accent (the one
 * status that matters in a list); `neutral` is no status at all. The window
 * maps each tone to its classes (components/ui/tone.ts).
 */
export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

/** One value's words: its label (a translation key) and its badge tone. */
export interface EnumEntry {
  label: string;
  tone?: Tone;
}

export interface EnumDefinition<T extends string, E extends EnumEntry = EnumEntry> {
  /** Every value, in the order lists show them (a zod enum takes it as is). */
  values: readonly [T, ...T[]];
  entries: Readonly<Record<T, E>>;
}

/** The value type of a definition. */
export type EnumValue<D extends EnumDefinition<string, EnumEntry>> = D["values"][number];

export function defineEnum<T extends string, E extends EnumEntry = EnumEntry>(entries: Record<T, E>): EnumDefinition<T, E> {
  return { values: Object.keys(entries) as [T, ...T[]], entries };
}

/** True for one of the definition's values. */
export const isEnumValue = <T extends string, E extends EnumEntry>(definition: EnumDefinition<T, E>, value: unknown): value is T =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(definition.entries, value);

/** True when a stored status (a plain string column) is one of `statuses`. */
export const hasStatus = <S extends string>(statuses: readonly S[], status: string | null | undefined): boolean =>
  status != null && (statuses as readonly string[]).includes(status);

// A record's status changes two ways: a plain status change (a table's
// status menu, the status RPC), or a dedicated action that does more than
// set the status (completing a repair order takes its parts from stock,
// invoicing makes the sale). The machine says which is which; the service
// refuses a plain change that is not allowed, and the window asks the same
// machine what its menus offer.

export interface StatusMachine<S extends string> {
  /** The statuses a new record may be saved in. */
  starts: readonly S[];
  /** The statuses a plain status change may move a record to, from each status. A status with none is final. */
  moves: Readonly<Record<S, readonly S[]>>;
  /** Statuses only a dedicated action reaches, by that action's name. */
  actions: Readonly<Partial<Record<S, string>>>;
  /** Statuses whose record is no longer edited, by the window or the service; a plain status change may still reopen it. */
  closed?: readonly S[];
}

/** The statuses only a dedicated action reaches: the ones that did more than set the status (stock taken, a sale made). */
export const actionStatuses = <S extends string>(machine: StatusMachine<S>): S[] => Object.keys(machine.actions) as S[];

/**
 * What moving a record from `from` (null for a new record) to `to` takes:
 * nothing ("same"), a plain status change ("move"), the dedicated action that
 * reaches `to` ("action"), or it cannot happen ("refused").
 */
export function statusMove<S extends string>(
  machine: StatusMachine<S>,
  from: string | null,
  to: string,
): "same" | "move" | "action" | "refused" {
  if (from === null) {
    if (machine.starts.includes(to as S)) return "move";
    return machine.actions[to as S] !== undefined ? "action" : "refused";
  }
  if (from === to) return "same";
  if (!Object.prototype.hasOwnProperty.call(machine.moves, from)) return "refused";
  const fromStatus = from as S;
  if (machine.actions[to as S] !== undefined) return machine.moves[fromStatus].length > 0 ? "action" : "refused";
  return machine.moves[fromStatus].includes(to as S) ? "move" : "refused";
}

/**
 * The statuses a menu must show disabled for a record now in `from` (null for a
 * new one): those no plain change reaches, except the ones reached through an
 * action the menu itself runs (`actionsHere`).
 */
export function statusesOutOfReach<S extends string>(
  machine: StatusMachine<S>,
  all: readonly S[],
  from: string | null,
  actionsHere: readonly string[] = [],
): S[] {
  return all.filter((to) => {
    const move = statusMove(machine, from, to);
    if (move === "action") return !actionsHere.includes(machine.actions[to] ?? "");
    return move === "refused";
  });
}
