// The business file's settings: one settings row (general, payment and
// procurement settings, the business time zone, the internal schedule's
// rules and what the country preset seeded), created with the business
// file; a read gives the defaults for anything not saved.

import { WEEKDAY_KEYS, normalizeSlotMinutes, readScheduleSettings, readWeek, type ScheduleSettings } from "../../../src/shared/schedule";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { roundMoney } from "../../../src/shared/rounding";
import { publicIdWith } from "../../../src/shared/public-ids";
import { logEntityActivity } from "../local/activity";
import { COUNTRY_SETTINGS } from "../../../src/shared/country-presets";
import { TAX_KINDS } from "../../../src/shared/tax-engine";
import {
  findSettingsRow,
  readCountrySettings,
  readGeneralSettings,
  sectionVersion,
  stampSections,
  readPaymentSettings,
  readProcurementSettings,
  readSeries,
  readTimeZone,
  readDocumentFormat,
  settingsView,
  type SettingsSection,
  type PaymentSettings,
} from "../local/business-settings";
import { followFirstAnswer } from "../local/delivery-costs";
import { runMutation, type LocalMutationExecutionContext } from "../local/mutations";
import { updateSingleton, versionConflict } from "../local/entity-store";
import { settings, type Settings } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcCtx, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";



const getSettings = defineHandler("settings.getSettings", async ({ db }) => settingsView(await findSettingsRow(db)));

/**
 * One settings write, run inside runMutation, recorded in History. Sections
 * are independent: a caller that read an older version (expectedVersion) is
 * refused as a conflict only when one of its own `sections` was written since
 * (the row's section versions), so two windows saving different sections both
 * apply. A section is the data key the write sets. `change` gives the data
 * to store from the current row; `result` shapes the reply.
 */
const writeSettings =
  (
    { session, args }: LocalRpcCtx,
    sections: readonly SettingsSection[],
    change: (existing: Settings) => Pick<Settings, "data">,
    result: (after: Settings) => Record<string, unknown>,
  ) =>
  async ({ tx, expectedVersion }: LocalMutationExecutionContext) => {
    const existing = await findSettingsRow(tx);
    if (
      expectedVersion == null ||
      expectedVersion > existing.version ||
      sections.some((section) => sectionVersion(existing, section) > expectedVersion)
    ) {
      throw versionConflict(existing, expectedVersion);
    }
    const set = change(existing);
    await updateSingleton(tx, settings, existing, existing.version, {
      data: stampSections(set.data, sections, existing.version + 1),
    });
    const after = await findSettingsRow(tx);
    await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "settings", before: existing, after });
    return {
      result: { ...result(after), version: after.version },
    };
  };

const withData = (existing: Settings, key: SettingsSection, value: unknown) => ({
  data: { ...((existing.data as Record<string, unknown>) ?? {}), [key]: value },
});

const updateSettings = defineHandler("settings.updateSettings", async (ctx) => {
  const baseRegisterAmount = ctx.args.baseRegisterAmount;
  if (!Number.isFinite(baseRegisterAmount) || baseRegisterAmount < 0) {
    throw new HttpError(400, "Base register amount must be a positive number");
  }
  // The schema refuses a code that is not ISO 4217; none given keeps the business currency.
  const currency = normalizeCurrencyCode(ctx.args.currency);
  return runMutation(ctx,
    writeSettings(
      ctx,
      ["general"],
      (existing) => {
        const nextCurrency = currency ?? readGeneralSettings(existing).currency;
        return withData(existing, "general", { baseRegisterAmount: roundMoney(baseRegisterAmount, nextCurrency), currency: nextCurrency });
      },
      readGeneralSettings,
    ),
  );
});

/** Save the bank account a payable document prints (IBAN, beneficiary, BIC). An empty IBAN clears it. */
const updatePaymentSettings = defineHandler("settings.updatePaymentSettings", async (ctx) => {
  // The argument schema normalized and checked it (ibanField).
  const iban = ctx.args.iban ?? "";
  const beneficiary = (ctx.args.beneficiary ?? "").trim();
  const bic = (ctx.args.bic ?? "").trim().toUpperCase();
  if (iban && !beneficiary) throw new HttpError(400, "Beneficiary name is required with an IBAN");
  const payment: PaymentSettings = iban
    ? { iban, beneficiary, bic: bic || null }
    : { iban: null, beneficiary: null, bic: null };
  return runMutation(ctx,
    writeSettings(
      ctx,
      ["payment"],
      (existing) => withData(existing, "payment", payment),
      (row) => ({ payment: readPaymentSettings(row) }),
    ),
  );
});

/** PO approval threshold. Null/empty clears it: approvals off. */
const updateProcurementSettings = defineHandler("settings.updateProcurementSettings", async (ctx) => {
  const { poApprovalThreshold: threshold, costsIncludeTax } = ctx.args;
  if (threshold != null && (!Number.isFinite(threshold) || threshold < 0)) {
    throw new HttpError(400, "The approval threshold must be zero or a positive amount");
  }
  const write = writeSettings(
    ctx,
    ["procurement"],
    // One left out stays as it is.
    (existing) => withData(existing, "procurement", {
      ...readProcurementSettings(existing),
      ...(threshold !== undefined ? { poApprovalThreshold: threshold == null ? null : roundMoney(threshold, readGeneralSettings(existing).currency) } : {}),
      ...(costsIncludeTax !== undefined ? { costsIncludeTax } : {}),
    }),
    (row) => ({ procurement: readProcurementSettings(row) }),
  );
  return runMutation(ctx, async (mutation) => {
    const before = readProcurementSettings(await findSettingsRow(mutation.tx));
    const saved = await write(mutation);
    followFirstAnswer(mutation.tx, before.costsIncludeTax);
    return saved;
  });
});

/** The business time zone (an IANA zone; the schema refuses an unknown one). */
const updateTimeZone = defineHandler("settings.updateTimeZone", async (ctx) =>
  runMutation(ctx,
    writeSettings(
      ctx,
      ["timeZone"],
      (existing) => withData(existing, "timeZone", ctx.args.timeZone),
      (row) => ({ timeZone: readTimeZone(row) }),
    ),
  ));

/** The date and number format documents print in (one of DOCUMENT_FORMATS; the schema refuses any other). */
const updateDocumentFormat = defineHandler("settings.updateDocumentFormat", async (ctx) =>
  runMutation(ctx,
    writeSettings(
      ctx,
      ["documentFormat"],
      (existing) => withData(existing, "documentFormat", ctx.args.documentFormat),
      (row) => ({ documentFormat: readDocumentFormat(row) }),
    ),
  ));

/**
 * The internal schedule's rules (slot length, buffer, back-to-back rule,
 * anchoring, duration rounding, opening hours and business closures), merged
 * over the saved ones: a field left out keeps its value.
 */
const updateScheduleSettings = defineHandler("settings.updateScheduleSettings", async (ctx) => {
  const { args } = ctx;
  const next = (current: ScheduleSettings): ScheduleSettings => {
    const hours = readWeek(
      Object.fromEntries(WEEKDAY_KEYS.map((key) => [key, { ...current.hours[key], ...args.hours?.[key] }])),
      current.hours,
    );
    return {
      slotMinutes: args.slotMinutes ? normalizeSlotMinutes(args.slotMinutes) : current.slotMinutes,
      bufferMinutes: args.bufferMinutes ?? current.bufferMinutes,
      backToBack: args.backToBack ?? current.backToBack,
      durationMode: args.durationMode ?? current.durationMode,
      anchorMode: args.anchorMode ?? current.anchorMode,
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
      ["schedule"],
      (existing) => ({
        data: {
          ...((existing.data as Record<string, unknown>) ?? {}),
          schedule: next(readScheduleSettings(existing)),
        },
      }),
      (row) => ({ schedule: readScheduleSettings(row) }),
    ),
  );
});

/**
 * Changes any of the settings the country preset seeded (each one given
 * replaces it whole). The business country itself stays as chosen at setup.
 */
const updateCountrySettings = defineHandler("settings.updateCountrySettings", async (ctx) => {
  const sections = COUNTRY_SETTINGS.filter(
    (key): key is Exclude<typeof key, "country"> => key !== "country" && ctx.args[key as Exclude<typeof key, "country">] !== undefined,
  );
  const change = Object.fromEntries(sections.map((key) => [key, ctx.args[key]]));
  return runMutation(ctx,
    writeSettings(
      ctx,
      sections,
      (existing) => {
        const data = { ...((existing.data as Record<string, unknown>) ?? {}), ...change };
        requireTaxGroupCodes(data as Parameters<typeof requireTaxGroupCodes>[0]);
        return { data };
      },
      readCountrySettings,
    ),
  );
});

/** One kind's document series: its prefix and whether it restarts each year. The next number uses them. */
const saveDocumentSeries = defineHandler("settings.saveDocumentSeries", async (ctx) => {
  const { kind, prefix, yearlyReset } = ctx.args;
  return runMutation(ctx,
    writeSettings(
      ctx,
      ["documentSeries"],
      (existing) => {
        const saved = ((existing.data as { documentSeries?: Record<string, unknown> } | null)?.documentSeries) ?? {};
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

/** An id with `prefix` that no entry of `list` has: a new tax code or group the caller sent without one. */
const newEntryId = (list: unknown, prefix: "TAX" | "TXG") => {
  const taken = new Set((Array.isArray(list) ? (list as Array<{ id: string }>) : []).map((item) => item.id));
  let id = publicIdWith(prefix);
  while (taken.has(id)) id = publicIdWith(prefix);
  return id;
};

const readTaxes = (row: Settings) => {
  const { taxCodes, taxGroups, defaultTaxGroup } = readCountrySettings(row);
  return { taxCodes, taxGroups, defaultTaxGroup };
};

/** Adds a tax code (named here when sent without an id), or replaces the one with its id (a rename or a new rate). Saved sales keep their snapshot. */
const saveTaxCode = defineHandler("settings.saveTaxCode", async (ctx) => {
  const { id, label, rate, kind, note, applyOnTop } = ctx.args;
  const traits = TAX_KINDS.entries[kind];
  return runMutation(ctx,
    writeSettings(
      ctx,
      ["taxCodes"],
      (existing) => {
        const data = (existing.data as Record<string, unknown>) ?? {};
        return withData(
          existing,
          "taxCodes",
          putById(data.taxCodes, {
            id: id ?? newEntryId(data.taxCodes, "TAX"),
            label,
            rate: traits.chargesTax ? rate : 0,
            kind,
            note: traits.printsNote ? note : {},
            applyOnTop: traits.chargesTax ? applyOnTop : false,
          }),
        );
      },
      readTaxes,
    ),
  );
});

/** Adds a tax group (named here when sent without an id), or replaces the one with its id; `isDefault` makes it the business default. */
const saveTaxGroup = defineHandler("settings.saveTaxGroup", async (ctx) => {
  const { id, label, codes, isDefault } = ctx.args;
  return runMutation(ctx,
    writeSettings(
      ctx,
      isDefault ? ["taxGroups", "defaultTaxGroup"] : ["taxGroups"],
      (existing) => {
        const current = (existing.data as Record<string, unknown>) ?? {};
        const groupId = id ?? newEntryId(current.taxGroups, "TXG");
        const data = {
          ...current,
          taxGroups: putById(current.taxGroups, { id: groupId, label, codes }),
          ...(isDefault ? { defaultTaxGroup: groupId } : {}),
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
      throw new HttpError(400, "Tax group {{group}} names a tax code that does not exist: {{codes}}", { group: group.id, codes: missing.join(", ") });
    }
  }
  if (data.defaultTaxGroup != null && !(data.taxGroups ?? []).some((group) => group.id === data.defaultTaxGroup)) {
    throw new HttpError(400, "The default tax group does not exist: {{group}}", { group: data.defaultTaxGroup });
  }
}

export const settingsHandlers = {
  "settings.getSettings": getSettings,
  "settings.updateSettings": updateSettings,
  "settings.updatePaymentSettings": updatePaymentSettings,
  "settings.updateProcurementSettings": updateProcurementSettings,
  "settings.updateTimeZone": updateTimeZone,
  "settings.updateDocumentFormat": updateDocumentFormat,
  "settings.updateScheduleSettings": updateScheduleSettings,
  "settings.updateCountrySettings": updateCountrySettings,
  "settings.saveTaxCode": saveTaxCode,
  "settings.saveTaxGroup": saveTaxGroup,
  "settings.saveDocumentSeries": saveDocumentSeries,
} satisfies RpcTable<RpcHandler>;
