// The booking page's settings (settings.data.booking), still on Postgres: they
// move to the business file with "Appointments on an internal schedule; public
// booking removed". The rest of the settings run on the business file
// (./settings.ts).
import { and, eq } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { settings } from "../db/schema";
import { DEFAULT_BOOKING_HOURS, readBookingSettings, type BookingHoursDay } from "./booking";
import { DEFAULT_CURRENCY_CODE } from "../lib/normalize";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import type { RpcHandler } from "./types";

async function findForOrg(db: Db, organizationId: string) {
  const rows = await db
    .select()
    .from(settings)
    .where(eq(settings.organizationId, organizationId))
    .limit(1);
  return rows[0] ?? null;
}

/** Online booking page config. Enabling for the first time
 *  mints the public page token; disabling keeps it (re-enable = same URL). */
const updateBookingSettings: RpcHandler = async ({ db, env, session, args, pool }) => {
  const { organizationId, userId } = session;
  const existing = await findForOrg(db, organizationId);
  const current = readBookingSettings(existing);
  const enabled =
    args.enabled === undefined ? current.enabled : args.enabled === true;
  const hoursIn = (args.hours ?? {}) as Record<string, Partial<BookingHoursDay>>;
  const hours: Record<string, BookingHoursDay> = {};
  const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
  for (const dayKey of ["1", "2", "3", "4", "5", "6", "7"]) {
    const base = current.hours[dayKey] ?? DEFAULT_BOOKING_HOURS[dayKey];
    const next = hoursIn[dayKey] ?? {};
    const from = typeof next.from === "string" && HHMM.test(next.from) ? next.from : base.from;
    const to = typeof next.to === "string" && HHMM.test(next.to) ? next.to : base.to;
    hours[dayKey] = { open: next.open === undefined ? base.open : next.open === true, from, to };
  }
  const mintToken = () => {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };
  const booking = {
    enabled,
    token: current.token ?? (enabled ? mintToken() : null),
    slotMinutes: Math.min(
      240,
      Math.max(
        5,
        Math.ceil((Number(args.slotMinutes) || current.slotMinutes) / 5) * 5,
      ),
    ),
    capacity: Math.min(20, Math.max(1, Math.trunc(Number(args.capacity) || current.capacity))),
    leadHours: Math.min(168, Math.max(0, Number(args.leadHours ?? current.leadHours) || 0)),
    cancelNoticeHours: Math.min(
      720,
      Math.max(0, Number(args.cancelNoticeHours ?? current.cancelNoticeHours) || 0),
    ),
    horizonDays: Math.min(90, Math.max(1, Math.trunc(Number(args.horizonDays) || current.horizonDays))),
    locationId: typeof args.locationId === "string" && args.locationId ? String(args.locationId) : current.locationId,
    customerSelfManage:
      args.customerSelfManage === undefined
        ? current.customerSelfManage
        : args.customerSelfManage === true,
    backToBack: ["off", "on", "only"].includes(String(args.backToBack))
      ? args.backToBack
      : current.backToBack,
    bufferMinutes: Math.min(
      120,
      Math.max(0, Math.trunc(Number(args.bufferMinutes ?? current.bufferMinutes) || 0)),
    ),
    durationMode: args.durationMode === "round" ? "round" : args.durationMode === "exact" ? "exact" : current.durationMode,
    anchorMode: args.anchorMode === "open" ? "open" : args.anchorMode === "clock" ? "clock" : current.anchorMode,
    layout: args.layout === "compact" ? "compact" : args.layout === "standard" ? "standard" : current.layout,
    template:
      args.template === "minimal" || args.template === "bold" || args.template === "classic"
        ? args.template
        : current.template,
    radius:
      ["sharp", "small", "large", "round"].includes(String(args.radius))
        ? args.radius
        : current.radius,
    accentColor:
      typeof args.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(args.accentColor)
        ? args.accentColor.toLowerCase()
        : current.accentColor,
    languages: Array.isArray(args.languages)
      ? [...new Set(args.languages.map(String))].filter(
          (language): language is "el" | "en" => language === "el" || language === "en",
        )
      : current.languages,
    defaultLanguage:
      args.defaultLanguage === "en" || args.defaultLanguage === "el"
        ? args.defaultLanguage
        : current.defaultLanguage,
    currency:
      typeof args.bookingCurrency === "string" && /^[A-Z]{3}$/.test(args.bookingCurrency)
        ? args.bookingCurrency
        : current.currency,
    timezone:
      typeof args.timezone === "string" && args.timezone.trim()
        ? args.timezone.trim().slice(0, 100)
        : current.timezone,
    homeUrl:
      typeof args.homeUrl === "string"
        ? args.homeUrl.trim().slice(0, 200)
        : current.homeUrl,
    staffClosures: Array.isArray(args.staffClosures)
      ? args.staffClosures
          .map((rule: Record<string, unknown>) => ({
            id: String(rule.id ?? "").trim(),
            staffIds: Array.isArray(rule.staffIds)
              ? [...new Set(rule.staffIds.map(String))].slice(0, 100)
              : [],
            dateFrom: String(rule.dateFrom ?? ""),
            dateTo: String(rule.dateTo ?? ""),
            allDay: rule.allDay !== false,
            start: String(rule.start ?? "09:00"),
            end: String(rule.end ?? "17:00"),
            recurrence:
              rule.recurrence === "weekly" || rule.recurrence === "monthly"
                ? rule.recurrence
                : ("none" as const),
            weekdays: Array.isArray(rule.weekdays)
              ? [...new Set(rule.weekdays.map(Number))].filter(
                  (day) => Number.isInteger(day) && day >= 1 && day <= 7,
                )
              : undefined,
            label: String(rule.label ?? "").trim().slice(0, 200) || undefined,
          }))
          .filter(
            (rule) =>
              rule.id &&
              rule.staffIds.length > 0 &&
              /^\d{4}-\d{2}-\d{2}$/.test(rule.dateFrom) &&
              /^\d{4}-\d{2}-\d{2}$/.test(rule.dateTo) &&
              rule.dateFrom <= rule.dateTo &&
              /^([01]\d|2[0-3]):[0-5]\d$/.test(rule.start) &&
              /^([01]\d|2[0-3]):[0-5]\d$/.test(rule.end),
          )
          .slice(0, 500)
      : current.staffClosures,
    closures: Array.isArray(args.closures)
      ? [...new Set(args.closures.map(String))].filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
      : current.closures,
    recurringClosures: Array.isArray(args.recurringClosures)
      ? args.recurringClosures
          .map((item: { monthDay?: unknown; label?: unknown }) => ({
            monthDay: String(item.monthDay ?? ""),
            label: String(item.label ?? "").trim() || undefined,
          }))
          .filter((item: { monthDay: string }) => /^\d{2}-\d{2}$/.test(item.monthDay))
      : current.recurringClosures,
    specialHours:
      args.specialHours && typeof args.specialHours === "object"
        ? args.specialHours
        : current.specialHours,
    hours,
  };

  const activePool = pool ?? createPool(env);
  const result = await runOrgMutation(
    {
      pool: activePool,
      organizationId,
      operationName: "settings.updateBookingSettings",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: {
        isolation: "serializable",
        versionPolicy: "optional",
        externalEffects: "none",
      },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [
        { table: "settings", publicId: organizationId },
      ]);
      const currentRow = await findForOrg(tx, organizationId);
      const now = Date.now();
      const nextData = {
        ...((currentRow?.data as Record<string, unknown>) ?? {}),
        booking,
      };
      if (currentRow) {
        const updated = await tx
          .update(settings)
          .set({
            data: nextData,
            deletedAt: null,
            deletedByUserId: null,
            version: atomicVersionIncrement(settings.version),
            updatedAt: now,
            updatedByUserId: userId,
          })
          .where(
            expectedVersion == null
              ? eq(settings.id, currentRow.id)
              : and(
                  eq(settings.id, currentRow.id),
                  eq(settings.version, expectedVersion),
                ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => findForOrg(tx, organizationId),
            safeCurrent: (row) => ({
              booking: readBookingSettings(row),
              version: row.version,
              deletedAt: row.deletedAt,
            }),
          });
        }
      } else {
        await tx.insert(settings).values({
          organizationId,
          baseRegisterAmount: 100,
          currency: DEFAULT_CURRENCY_CODE,
          data: nextData,
          createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId }),
        });
      }
      const after = await findForOrg(tx, organizationId);
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "settings", before: currentRow, after },
      );
      return {
        result: { booking, version: after?.version ?? 1 },
        entityKinds: ["settings"],
        touchedSyncIds: [
          currentRow?.syncId ?? args.syncId ?? `settings:${organizationId}`,
        ],
      };
    },
  );
  if (!pool) await activePool.end().catch(() => undefined);
  return result;
};

export const bookingSettingsHandlers: Record<string, RpcHandler> = {
  "settings.updateBookingSettings": updateBookingSettings,
};

export const bookingSettingsMutations = ["settings.updateBookingSettings"];
