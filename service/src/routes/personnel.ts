// Staff members on the business file: ordinary records of who works where,
// when and on what (working hours, bookable services and their overrides). A
// staff member grants nobody access. The official job title is optional.
import type { RpcParsedArgs } from "../../../src/shared/rpc-schemas";
import { isNull } from "drizzle-orm";

import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { toOptionalPhone, toOptionalString } from "../lib/normalize";
import { FieldError } from "../local/imports";
import { findOfficialJobTitle } from "../../../src/shared/official-job-titles";
import { logEntityActivity } from "../local/activity";
import { runMutation } from "../local/mutations";
import { personnel, type Person, createStamp } from "../local/schema";
import { optionalLocation, resolveLocation } from "./locations";
import { readSettings } from "../local/business-settings";
import { roundMoney } from "../../../src/shared/rounding";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findForUpsert, findLive, softDelete, updateVersioned } from "../local/entity-store";


/** A staff member as every read and save returns it: the publicId is its id. */
function personnelResponse(row: Person) {
  // The stored ESCO code's title, read from the dataset in both languages.
  const title = findOfficialJobTitle(row.officialTitleCode);
  return {
    ...row,
    id: row.publicId,
    officialTitleUri: title?.uri ?? null,
    officialTitleLabelEn: title?.labelEn ?? null,
    officialTitleLabelEl: title?.labelEl ?? null,
    iscoCode: title?.iscoCode ?? null,
    iscoGroup: title?.iscoGroup || null,
    workingHours: row.workingHours ?? undefined,
    bookableServiceIds: row.bookableServiceIds ?? [],
    bookableServiceOverrides: row.bookableServiceOverrides ?? {},
  };
}

const getPersonnel = defineHandler("personnel.getPersonnel", async ({ db, args }) => {
  const row = await findLive(db, personnel, args.id);
  return row ? personnelResponse(row) : null;
});

export const listPersonnel = defineHandler("personnel.listPersonnel", async ({ db }) => {
  const rows = await db
    .select()
    .from(personnel)
    .where(isNull(personnel.deletedAt));

  return rows
    .sort((l, r) => {
      if (l.employmentStatus !== r.employmentStatus) {
        if (l.employmentStatus === "active") return -1;
        if (r.employmentStatus === "active") return 1;
      }
      return l.fullName.localeCompare(r.fullName);
    })
    .map(personnelResponse);
});

function buildPayload(args: RpcParsedArgs<"personnel.upsertPersonnel">, businessCountry: string, existing?: Person | null) {
  const { firstName, lastName } = args;
  // The job title is optional (a save without one clears it); one given is an ESCO code the dataset has.
  const officialTitleCode = toOptionalString(args.officialTitleCode) ?? null;
  if (officialTitleCode && !findOfficialJobTitle(officialTitleCode)) {
    throw new FieldError("officialTitleCode", "Official title must come from ESCO");
  }
  return {
    firstName,
    lastName,
    fullName: `${firstName} ${lastName}`.trim(),
    preferredName: toOptionalString(args.preferredName),
    officialTitleCode,
    department: toOptionalString(args.department),
    employmentType: args.employmentType,
    employmentStatus: args.employmentStatus,
    startDate: toOptionalString(args.startDate),
    endDate: toOptionalString(args.endDate),
    workingHours: args.workingHours ?? null,
    bookableServiceIds: args.bookableServiceIds ?? [],
    bookableServiceOverrides: args.bookableServiceOverrides === undefined ? (existing?.bookableServiceOverrides ?? {}) : (args.bookableServiceOverrides ?? {}),
    calendarColor: toOptionalString(args.calendarColor),
    payType: args.payType ?? null,
    salaryAmount: args.salaryAmount ?? null,
    hourlyRate: args.hourlyRate ?? null,
    email: toOptionalString(args.email),
    phone: toOptionalPhone(args.phone, { businessCountry }),
    taxId: toOptionalString(args.taxId),
    socialInsuranceNumber: toOptionalString(args.socialInsuranceNumber),
    emergencyContactName: toOptionalString(args.emergencyContactName),
    emergencyContactPhone: toOptionalPhone(args.emergencyContactPhone, { businessCountry }),
    notes: toOptionalString(args.notes),
  };
}

const upsertPersonnel = defineHandler("personnel.upsertPersonnel", async ({ pool, session, args }) => {
  return await runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const now = Date.now();
    const providedLocationId = await optionalLocation(tx, args.locationId);
    const existing = args.id ? await findForUpsert(tx, personnel, args.id, expectedVersion) : null;
    const { currency } = await readSettings(tx);
    const raw = buildPayload(args, session.businessCountry, existing);
    const payload = {
      ...raw,
      salaryAmount: raw.salaryAmount == null ? null : roundMoney(raw.salaryAmount, currency),
      hourlyRate: raw.hourlyRate == null ? null : roundMoney(raw.hourlyRate, currency),
    };
    let saved: Person;
    if (existing) {
      saved = await updateVersioned(tx, personnel, existing, expectedVersion, {
        ...payload,
        ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
      });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "personnel", before: existing, after: saved });
    } else {
      const publicId = args.id
        ? normalizePublicId(args.id)
        : allocatePublicId(tx, "personnel");
      const rows = await tx.insert(personnel).values({
        publicId,
        locationId: providedLocationId ?? await resolveLocation(tx, undefined),
        ...createStamp(now),
        ...payload,
      }).returning();
      saved = rows[0]!;
      await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "personnel", before: null, after: saved });
    }
    return { result: personnelResponse(saved) };
  });
});

const deletePersonnel = defineHandler("personnel.deletePersonnel", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, personnel, { id: args.id, expectedVersion, entityType: "personnel" });
    return { result: { success: true } };
  }));

export const personnelHandlers = {
  "personnel.getPersonnel": getPersonnel,
  "personnel.listPersonnel": listPersonnel,
  "personnel.upsertPersonnel": upsertPersonnel,
  "personnel.deletePersonnel": deletePersonnel,
} satisfies RpcTable<RpcHandler>;
