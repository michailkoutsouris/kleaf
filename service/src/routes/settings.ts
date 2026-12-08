// The business file's settings: one settings row (general, payment and
// procurement settings, the business time zone, the internal schedule's
// rules and what the country preset seeded), created with the business
// file; a read falls back to the defaults for anything not saved.
import { and, eq } from "drizzle-orm";

import { DEFAULT_OPENING_HOURS, TIME_RE, normalizeSlotMinutes, readScheduleSettings, type DayHours, type ScheduleSettings, type StaffClosureRule } from "../../../src/shared/schedule";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { buildCreateSyncFields } from "../lib/sync";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { DEFAULT_BASE_REGISTER_AMOUNT } from "../../../src/shared/register-closure";
import { logEntityActivity } from "../local/activity";
import {
  COUNTRY_SETTINGS,
  findSettingsRow,
  readCountrySettings,
  readPaymentSettings,
  readProcurementSettings,
  readSeries,
  readTimeZone,
  settingsView,
  type PaymentSettings,
} from "../local/business-settings";
import type { LocalDb as Db } from "../local/database";
import {
  atomicVersionIncrement,
  runMutation,
  type LocalMutationExecutionContext,
} from "../local/mutations";
import { settings, type Settings } from "../local/schema";
import { HttpError } from "../session";
import { defineHandler, type LocalRpcCtx, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";

/** The settings row a write changes, deleted or not. */
async function findForOrg(db: Db) {
  const rows = await db.select().from(settings).limit(1);
  return rows[0] ?? null;
}

/** IBAN mod-97 check (ISO 13616): move the first 4 chars to the end,
 *  letters → 10..35, big-number mod 97 must equal 1. */
function isValidIban(raw: string): boolean {
  const iban = raw.replaceAll(" ", "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const value = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export const getSettings = defineHandler(async ({ db }) => settingsView(await findSettingsRow(db)));

/**
 * One settings write, run inside runMutation: an optionally version-checked
 * update of the business file's settings row (created on the first save),
 * recorded in History. `change` gives the columns to set from the current row;
 * `result` shapes the reply.
 */
const writeSettings =
  (
    { session, args }: LocalRpcCtx,
    change: (existing: Settings | null) => Partial<Pick<Settings, "baseRegisterAmount" | "currency" | "data">>,
    result: (after: Settings) => Record<string, unknown>,
  ) =>
  async ({ tx, expectedVersion }: LocalMutationExecutionContext) => {
    const existing = await findForOrg(tx);
    const now = Date.now();
    const values = change(existing);
    if (existing) {
      const updated = await tx
        .update(settings)
        .set({
          ...values,
          deletedAt: null,
          version: atomicVersionIncrement(settings.version),
          updatedAt: now,
        })
        .where(and(eq(settings.id, existing.id), expectedVersion == null ? undefined : eq(settings.version, expectedVersion)))
        .returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated,
          expectedVersion,
          loadCurrent: () => findForOrg(tx),
          safeCurrent: (row) => ({ ...result(row), version: row.version, deletedAt: row.deletedAt }),
        });
      }
    } else {
      await tx.insert(settings).values({
        baseRegisterAmount: DEFAULT_BASE_REGISTER_AMOUNT,
        ...values,
        createdAt: now,
        ...buildCreateSyncFields({ now }),
      });
    }
    const after = (await findForOrg(tx))!;
    await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "settings", before: existing, after });
    return {
      result: { ...result(after), version: after.version },
    };
  };

const withData = (existing: Settings | null, key: string, value: unknown) => ({
  data: { ...((existing?.data as Record<string, unknown>) ?? {}), [key]: value },
});

const updateSettings = defineHandler(async (ctx) => {
  const baseRegisterAmount = Number(ctx.args.baseRegisterAmount);
  if (!Number.isFinite(baseRegisterAmount) || baseRegisterAmount < 0) {
    throw new HttpError(400, "Base register amount must be a positive number");
  }
  // The schema refuses a code that is not ISO 4217; none given keeps the business currency.
  const currency = normalizeCurrencyCode(ctx.args.currency);
  return runMutation(ctx,
    writeSettings(
      ctx,
      () => ({ baseRegisterAmount, ...(currency ? { currency } : {}) }),
      (row) => ({ baseRegisterAmount: Number(row.baseRegisterAmount), currency: normalizeCurrencyCode(row.currency) }),
    ),
  );
});

/** Save the payment identifiers for the IRIS/SEPA document QR. An empty IBAN clears them. */
const updatePaymentSettings = defineHandler(async (ctx) => {
  const iban = String(ctx.args.iban ?? "").replaceAll(" ", "").toUpperCase();
  const beneficiary = String(ctx.args.beneficiary ?? "").trim();
  const bic = String(ctx.args.bic ?? "").trim().toUpperCase();
  if (iban && !isValidIban(iban)) throw new HttpError(400, "Invalid IBAN");
  if (iban && !beneficiary) throw new HttpError(400, "Beneficiary name is required with an IBAN");
  const payment: PaymentSettings = iban
    ? { iban, beneficiary, bic: bic || null }
    : { iban: null, beneficiary: null, bic: null };
  return runMutation(ctx,
    writeSettings(
      ctx,
      (existing) => withData(existing, "payment", payment),
      (row) => ({ payment: readPaymentSettings(row) }),
    ),
  );
});

/** PO approval threshold. Null/empty clears it: approvals off. */
const updateProcurementSettings = defineHandler(async (ctx) => {
  const raw = ctx.args.poApprovalThreshold;
  const threshold = raw == null || raw === "" ? null : Number(raw);
  if (threshold != null && (!Number.isFinite(threshold) || threshold < 0)) {
    throw new HttpError(400, "The approval threshold must be zero or a positive amount");
  }
  return runMutation(ctx,
    writeSettings(
      ctx,
      (existing) => withData(existing, "procurement", { poApprovalThreshold: threshold }),
      (row) => ({ procurement: readProcurementSettings(row) }),
    ),
  );
});

/** The business time zone (an IANA zone; the schema refuses an unknown one). */
const updateTimeZone = defineHandler(async (ctx) =>
  runMutation(ctx,
    writeSettings(
      ctx,
      (existing) => withData(existing, "timeZone", ctx.args.timeZone),
      (row) => ({ timeZone: readTimeZone(row) }),
    ),
  ));

/**
 * The internal schedule's rules (slot length, buffer, back-to-back rule,
 * anchoring, duration rounding, opening hours, business closures and staff
 * closure rules), merged over the saved ones: a field left out keeps its
 * value. `timeZone` sets the one business time zone, as updateTimeZone does.
 */
const updateScheduleSettings = defineHandler(async (ctx) => {
  const { args } = ctx;
  const next = (current: ScheduleSettings): ScheduleSettings => {
    const hoursIn = (args.hours ?? {}) as Record<string, Partial<DayHours>>;
    const hours: Record<string, DayHours> = {};
    for (const dayKey of ["1", "2", "3", "4", "5", "6", "7"]) {
      const base = current.hours[dayKey] ?? DEFAULT_OPENING_HOURS[dayKey];
      const day = hoursIn[dayKey] ?? {};
      hours[dayKey] = {
        open: day.open === undefined ? base.open : day.open === true,
        from: typeof day.from === "string" && TIME_RE.test(day.from) ? day.from : base.from,
        to: typeof day.to === "string" && TIME_RE.test(day.to) ? day.to : base.to,
      };
    }
    return {
      slotMinutes: args.slotMinutes ? normalizeSlotMinutes(Number(args.slotMinutes)) : current.slotMinutes,
      bufferMinutes: args.bufferMinutes == null ? current.bufferMinutes : Math.min(120, Math.max(0, Math.trunc(Number(args.bufferMinutes)))),
      backToBack: args.backToBack ?? current.backToBack,
      durationMode: args.durationMode ?? current.durationMode,
      anchorMode: args.anchorMode ?? current.anchorMode,
      // The schema checked each rule's dates, times and repeat; a range that ends before it starts is dropped.
      staffClosures: Array.isArray(args.staffClosures)
        ? (args.staffClosures as StaffClosureRule[])
            .filter((rule) => rule.dateFrom <= rule.dateTo)
            .map((rule) => ({
              ...rule,
              staffIds: [...new Set(rule.staffIds.map(String))],
              weekdays: rule.weekdays ? [...new Set(rule.weekdays)] : undefined,
              label: rule.label?.trim() || undefined,
            }))
        : current.staffClosures,
      closures: Array.isArray(args.closures) ? [...new Set(args.closures.map(String))] as string[] : current.closures,
      recurringClosures: Array.isArray(args.recurringClosures)
        ? args.recurringClosures.map((item: { monthDay: string; label?: string | null }) => ({
            monthDay: item.monthDay,
            label: item.label?.trim() || undefined,
          }))
        : current.recurringClosures,
      specialHours: args.specialHours ?? current.specialHours,
      hours,
    };
  };
  return runMutation(ctx,
    writeSettings(
      ctx,
      (existing) => ({
        data: {
          ...((existing?.data as Record<string, unknown>) ?? {}),
          schedule: next(readScheduleSettings(existing)),
          ...(args.timeZone ? { timeZone: args.timeZone } : {}),
        },
      }),
      (row) => ({ schedule: readScheduleSettings(row), timeZone: readTimeZone(row) }),
    ),
  );
});

/**
 * Changes any of the settings the country preset seeded (each one given
 * replaces it whole). The business country itself stays as chosen at setup.
 */
const updateCountrySettings = defineHandler(async (ctx) => {
  const change = Object.fromEntries(
    COUNTRY_SETTINGS.filter((key) => key !== "country" && ctx.args[key] !== undefined).map((key) => [key, ctx.args[key]]),
  );
  return runMutation(ctx,
    writeSettings(
      ctx,
      (existing) => {
        const data = { ...((existing?.data as Record<string, unknown>) ?? {}), ...change };
        requireTaxGroupCodes(data as Parameters<typeof requireTaxGroupCodes>[0]);
        return { data };
      },
      readCountrySettings,
    ),
  );
});

/** One kind's document series: its prefix and whether it restarts each year. The next number uses them. */
const saveDocumentSeries = defineHandler(async (ctx) => {
  const { kind, prefix, yearlyReset } = ctx.args;
  return runMutation(ctx,
    writeSettings(
      ctx,
      (existing) => {
        const saved = ((existing?.data as { documentSeries?: Record<string, unknown> } | null)?.documentSeries) ?? {};
        return withData(existing, "documentSeries", { ...saved, [kind]: { prefix, yearlyReset } });
      },
      (row) => ({ documentSeries: readSeries(row) }),
    ),
  );
});

/** Puts `entry` in place of the one with its id, or at the end. */
const putById = <T extends { id: string }>(list: unknown, entry: T): T[] => {
  const entries = Array.isArray(list) ? (list as T[]) : [];
  return entries.some((item) => item.id === entry.id)
    ? entries.map((item) => (item.id === entry.id ? entry : item))
    : [...entries, entry];
};

const readTaxes = (row: Settings) => {
  const { taxCodes, taxGroups, defaultTaxGroup } = readCountrySettings(row);
  return { taxCodes, taxGroups, defaultTaxGroup };
};

/** Adds a tax code, or replaces the one with its id (a rename or a new rate). Saved sales keep their snapshot. */
const saveTaxCode = defineHandler(async (ctx) => {
  const { id, label, rate, kind, note, applyOnTop } = ctx.args;
  return runMutation(ctx,
    writeSettings(
      ctx,
      (existing) => {
        const data = (existing?.data as Record<string, unknown>) ?? {};
        return withData(existing, "taxCodes", putById(data.taxCodes, { id, label, rate, kind, note, applyOnTop }));
      },
      readTaxes,
    ),
  );
});

/** Adds a tax group, or replaces the one with its id; `isDefault` makes it the business default. */
const saveTaxGroup = defineHandler(async (ctx) => {
  const { id, label, codes, isDefault } = ctx.args;
  return runMutation(ctx,
    writeSettings(
      ctx,
      (existing) => {
        const current = (existing?.data as Record<string, unknown>) ?? {};
        const data = {
          ...current,
          taxGroups: putById(current.taxGroups, { id, label, codes }),
          ...(isDefault ? { defaultTaxGroup: id } : {}),
        };
        requireTaxGroupCodes(data as Parameters<typeof requireTaxGroupCodes>[0]);
        return { data };
      },
      readTaxes,
    ),
  );
});

/** Every tax group names existing tax codes, and the default tax group exists. */
function requireTaxGroupCodes(data: {
  taxCodes?: Array<{ id: string }> | null;
  taxGroups?: Array<{ id: string; codes: string[] }> | null;
  defaultTaxGroup?: string | null;
}) {
  const codes = new Set((data.taxCodes ?? []).map((code) => code.id));
  for (const group of data.taxGroups ?? []) {
    const missing = group.codes.filter((id) => !codes.has(id));
    if (missing.length) {
      throw new HttpError(400, `Tax group ${group.id} names a tax code that does not exist: ${missing.join(", ")}`);
    }
  }
  if (data.defaultTaxGroup != null && !(data.taxGroups ?? []).some((group) => group.id === data.defaultTaxGroup)) {
    throw new HttpError(400, `The default tax group does not exist: ${data.defaultTaxGroup}`);
  }
}

export const settingsHandlers = {
  "settings.getSettings": getSettings,
  "settings.updateSettings": updateSettings,
  "settings.updatePaymentSettings": updatePaymentSettings,
  "settings.updateProcurementSettings": updateProcurementSettings,
  "settings.updateTimeZone": updateTimeZone,
  "settings.updateScheduleSettings": updateScheduleSettings,
  "settings.updateCountrySettings": updateCountrySettings,
  "settings.saveTaxCode": saveTaxCode,
  "settings.saveTaxGroup": saveTaxGroup,
  "settings.saveDocumentSeries": saveDocumentSeries,
} satisfies RpcTable<RpcHandler>;
