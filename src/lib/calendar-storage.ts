import { createClientMutationId, rpcMutation } from "@/lib/rpc-client";
import type {
  CalendarEventFormValues,
  CalendarEventRecord,
  CalendarSourceRecord,
} from "@/lib/calendar-events";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";


export async function saveCalendarEvent(values: CalendarEventFormValues) {
  const {
    repeatFrequency: _repeatFrequency,
    repeatInterval: _repeatInterval,
    repeatEndMode: _repeatEndMode,
    repeatUntil: _repeatUntil,
    repeatCount: _repeatCount,
    ...eventValues
  } = values;
  const eventId = values.id ?? publicIdWith("CAL");
  const saved = await rpcMutation<CalendarEventRecord>(
    api.calendar.upsertCalendarEvent,
    {
      ...eventValues,
      id: eventId,
      clientMutationId: createClientMutationId(),
    },
  );
  return saved;
}

export async function deleteCalendarEvent(id: string) {
  const saved = await rpcMutation<{ id: string }>(
    api.calendar.deleteCalendarEvent,
    {
      id,
      clientMutationId: createClientMutationId(),
    },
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
  const saved = await rpcMutation<CalendarSourceRecord>(api.calendar.upsertCalendar, {
    ...payload,
    clientMutationId: createClientMutationId(),
  });
  return saved;
}

/** Deletes a local calendar; the server refuses while events are on it. */
export async function deleteCalendar(id: string) {
  const deleted = await rpcMutation<{ id: string }>(api.calendar.deleteCalendar, {
    id,
    clientMutationId: createClientMutationId(),
  });
  return deleted;
}
