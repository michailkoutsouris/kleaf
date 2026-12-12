import { rpcMutation } from "@/lib/rpc-client";
import type {
  CalendarEventFormValues,
} from "./calendar-events";
import { publicIdWith } from "@/shared/public-ids";
import { normalizeRecurrence } from "@/shared/recurrence";
import { api } from "@/lib/rpc-api";


export async function saveCalendarEvent(values: CalendarEventFormValues) {
  const { recurrence, ...eventValues } = values;
  const eventId = values.id ?? publicIdWith("CAL");
  const saved = await rpcMutation(
    api.calendar.upsertCalendarEvent,
    {
      ...eventValues,
      recurrence: normalizeRecurrence(recurrence) ?? null,
      id: eventId,
    },
  );
  return saved;
}

export async function deleteCalendarEvent(id: string, options: { cascade?: boolean } = {}) {
  const saved = await rpcMutation(
    api.calendar.deleteCalendarEvent,
    { id, ...options },
  );
  return saved;
}

export type CalendarSavePayload = {
  id?: string;
  title: string;
  color: string;
  defaultVisible: boolean;
  expectedVersion?: number;
};

/** Adds a local calendar, or edits one's title, colour and default visibility. */
export async function saveCalendar(payload: CalendarSavePayload) {
  const saved = await rpcMutation(api.calendar.upsertCalendar, {
    ...payload,
  });
  return saved;
}

/** Deletes a local calendar; the server refuses while events are on it. */
export async function deleteCalendar(id: string, options: { cascade?: boolean } = {}) {
  const deleted = await rpcMutation(api.calendar.deleteCalendar, { id, ...options });
  return deleted;
}
