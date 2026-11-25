import { invalidateRpc } from "@/lib/query-client";
import {
  createClientMutationId,
  rpcApi,
  rpcMutation,
} from "@/lib/rpc-client";
import type { ScheduleSettings } from "@/lib/appointment-scheduling";
import { APPOINTMENTS_RPC_QUERIES } from "@/lib/vehicles-storage";

// Canonical appointment boundary for appointment-only pages. The underlying
// CRUD implementation remains shared with the established service appointment
// model so scheduling and vehicle workflows keep one source of truth.
export {
  deleteServiceAppointment,
  saveServiceAppointment,
  updateServiceAppointmentStatus,
  type ServiceAppointmentRecord,
  type ServiceAppointmentStatus,
} from "@/lib/vehicles-storage";

/**
 * Saves the internal schedule's rules (only the fields given) and, with
 * `timeZone`, the one business time zone. Slots, the schedule and every
 * setting that shows the zone are refreshed.
 */
export async function saveScheduleSettings(
  changes: Partial<ScheduleSettings> & { timeZone?: string },
): Promise<{ schedule: ScheduleSettings; timeZone: string; version: number }> {
  const saved = await rpcMutation<{ schedule: ScheduleSettings; timeZone: string; version: number }>(
    rpcApi.settings.updateScheduleSettings,
    { ...changes, clientMutationId: createClientMutationId() },
  );
  invalidateRpc([rpcApi.settings.getSettings, ...APPOINTMENTS_RPC_QUERIES]);
  return saved;
}
