// When a recurring expense or a recurring sale falls due next: the one rule both
// keep their dates by. Neither posts on its own; each steps its schedule in the
// write transaction that makes its expense or sale.
import { DEFAULT_RECURRENCE, normalizeRecurrence, nthRecurrenceDate, type RecurrenceRule } from "../../../src/shared/recurrence";

/** The schedule columns both tables keep (`schedule` in ./schema.ts). */
interface Schedule {
  recurrence: RecurrenceRule;
  firstDueDate: string;
  postedCount: number;
  nextDueDate: string;
  isActive: boolean | null;
}

/** Strips weekdays: both step by period from their first due date. */
const byPeriod = (value: unknown): RecurrenceRule | undefined => {
  const rule = normalizeRecurrence(value);
  if (!rule) return undefined;
  const { weekdays: _weekdays, ...rest } = rule;
  return rest;
};

/** Whether a rule has nothing left to post: its count reached, or its next date past its last. */
const hasEnded = (rule: RecurrenceRule, postedCount: number, nextDueDate: string) =>
  (rule.count != null && postedCount >= rule.count) || (rule.until != null && nextDueDate > rule.until);

/** The schedule a save leaves, over the stored one (`existing`; null for a new record). */
export function savedSchedule(existing: Schedule | null, asked: { recurrence?: unknown; nextDueDate: string; isActive?: boolean }): Schedule {
  const { nextDueDate } = asked; // a calendar date: its argument schema refuses any other
  const recurrence = byPeriod(asked.recurrence) ?? existing?.recurrence ?? DEFAULT_RECURRENCE;
  // Another date or period starts the count again from the date given; another end keeps both (a 31st stays a 31st).
  const restarts =
    !existing ||
    nextDueDate !== existing.nextDueDate ||
    recurrence.frequency !== existing.recurrence.frequency ||
    recurrence.interval !== existing.recurrence.interval;
  const postedCount = restarts ? 0 : existing.postedCount;
  const endChanged = existing != null && (recurrence.count !== existing.recurrence.count || recurrence.until !== existing.recurrence.until);
  const isActive = restarts || endChanged ? !hasEnded(recurrence, postedCount, nextDueDate) : existing.isActive;
  return {
    recurrence,
    firstDueDate: restarts ? nextDueDate : existing.firstDueDate,
    postedCount,
    nextDueDate,
    isActive: asked.isActive === undefined ? isActive : Boolean(asked.isActive),
  };
}

/** What changes of a schedule once its next due one is made; the last one ends it. */
export function steppedSchedule({ recurrence, firstDueDate, postedCount: posted }: Schedule): Partial<Schedule> {
  const postedCount = posted + 1;
  const nextDueDate = nthRecurrenceDate(recurrence, firstDueDate, postedCount);
  return { nextDueDate, postedCount, ...(hasEnded(recurrence, postedCount, nextDueDate) ? { isActive: false } : {}) };
}
