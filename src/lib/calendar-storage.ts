import {
  createClientMutationId,
  rpcApi,
  rpcMutation,
} from "@/lib/rpc-client";
import { invalidateRpc, upsertRpcPageRow } from "@/lib/query-client";
import type {
  CalendarEventFormValues,
  CalendarEventRecord,
  CalendarSourceRecord,
} from "@/lib/calendar-events";
import { publicIdWith } from "@/shared/public-ids";

function randomId(prefix: string) {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const CALENDAR_RPC_QUERIES = ["calendar.listCalendarPageData", "activity.list"];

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
    rpcApi.calendar.upsertCalendarEvent,
    {
      ...eventValues,
      id: eventId,
      clientMutationId: createClientMutationId(),
      deviceId: randomId("calendar-device"),
      syncId: eventId,
    },
  );
  // Write-through: upsertCalendarEvent returns the projection event (id
  // `custom:<publicId>`) that matches the cached `events` field row id, so
  // prime it directly. (deleteCalendarEvent is left invalidate-only: it
  // returns the raw publicId, not the `custom:`-prefixed projection id, and
  // recurring events fan out into suffixed instance ids.)
  upsertRpcPageRow("calendar.listCalendarPageData", "events", saved);
  invalidateRpc(CALENDAR_RPC_QUERIES);
  return saved;
}

export async function deleteCalendarEvent(id: string) {
  const saved = await rpcMutation<{ id: string }>(
    rpcApi.calendar.deleteCalendarEvent,
    {
      id,
      clientMutationId: createClientMutationId(),
      deviceId: randomId("calendar-device"),
      syncId: id,
    },
  );
  invalidateRpc(CALENDAR_RPC_QUERIES);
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
  const saved = await rpcMutation<CalendarSourceRecord>(rpcApi.calendar.upsertCalendar, {
    ...payload,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(CALENDAR_RPC_QUERIES);
  return saved;
}

/** Deletes a local calendar; the server refuses while events are on it. */
export async function deleteCalendar(id: string) {
  const deleted = await rpcMutation<{ id: string }>(rpcApi.calendar.deleteCalendar, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(CALENDAR_RPC_QUERIES);
  return deleted;
}
