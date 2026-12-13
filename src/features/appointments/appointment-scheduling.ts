import {
  normalizeSlotMinutes,
  roundedServiceDuration,
  type ScheduleSettings as SharedScheduleSettings,
} from "@/shared/schedule";

// The window's side of the schedule: the schedule view's helpers. The rules themselves (a staff member's day, durations,
// slots) are src/shared/schedule.ts, the same code the local service runs.
export { normalizeSlotMinutes };

export type BookingDurationMode = SharedScheduleSettings["durationMode"];
export type ScheduleInteractionMode = "locked" | "appointment" | "closure";



/** The internal schedule's rules (settings.getSettings → schedule). */
export type ScheduleSettings = Pick<
  SharedScheduleSettings,
  "slotMinutes" | "backToBack" | "bufferMinutes" | "durationMode" | "anchorMode"
>;

export function roundedDurationMinutes(
  duration: number,
  slotMinutes: number,
  mode: BookingDurationMode,
): number {
  return roundedServiceDuration(duration, { slotMinutes: normalizeSlotMinutes(slotMinutes), durationMode: mode });
}
