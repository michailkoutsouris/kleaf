// Client data layer for scheduled report emails + threshold alerts.
// Reads go through useRpcQuery(api.schedules.listSchedules) in the page;
// writes are awaited RPC mutations (fresh clientMutationId + invalidate).
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";

export type ScheduleKind = "report" | "low_stock" | "receivables" | "expiring_lots" | "count_due" | "followups_due";
export type ScheduleCadence = "daily" | "weekly" | "monthly";
export type ScheduleStatus = "sent" | "skipped" | "empty" | "error";

export interface ScheduleRecord {
  id: string; // SCH-
  kind: ScheduleKind;
  savedReportId: string | null;
  name: string;
  cadence: ScheduleCadence;
  dayOfWeek: number | null; // ISO 1=Mon … 7=Sun
  dayOfMonth: number | null; // 1–28
  hourLocal: number; // 0–23, business time zone
  recipients: string[];
  enabled: boolean;
  lastRunAt: number | null;
  lastStatus: ScheduleStatus | null;
  lastError: string | null;
  createdAt: number;
  updatedAt: number | null;
}

export interface ScheduleSavePayload {
  id?: string;
  kind: ScheduleKind;
  savedReportId?: string;
  name?: string;
  cadence: ScheduleCadence;
  dayOfWeek?: number;
  dayOfMonth?: number;
  hourLocal: number;
  recipients: string[];
  enabled?: boolean;
}

export interface RunNowResult {
  status: ScheduleStatus;
  subject: string | null;
  error: string | null;
  recipients: string[];
  emailConfigured: boolean;
}

const SCHEDULE_QUERIES = [rpcApi.schedules.listSchedules];

export async function saveSchedule(input: ScheduleSavePayload): Promise<ScheduleRecord> {
  const saved = await rpcMutation<ScheduleRecord>(rpcApi.schedules.saveSchedule, {
    ...input,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(SCHEDULE_QUERIES);
  return saved;
}

export async function deleteSchedule(id: string): Promise<void> {
  await rpcMutation(rpcApi.schedules.deleteSchedule, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(SCHEDULE_QUERIES);
}

export async function runScheduleNow(id: string): Promise<RunNowResult> {
  const result = await rpcMutation<RunNowResult>(rpcApi.schedules.runNow, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(SCHEDULE_QUERIES); // lastRunAt/lastStatus changed
  return result;
}
