// The business profile: the optional issuer details printed on business
// documents. A business file keeps them in one business_profile row.

import { logEntityActivity } from "../local/activity";
import type { LocalDb } from "../local/database";
import { runMutation } from "../local/mutations";
import { updateSingleton } from "../local/entity-store";
import { businessProfile, type BusinessProfile } from "../local/schema";
import { defineHandler, type LocalRpcHandler, type RpcTable } from "./types";

export const ISSUER_FIELDS = [
  "companyName",
  "taxId",
  "taxOffice",
  "gemiNumber",
  "gemiOffice",
  "businessProfession",
  "street",
  "streetNumber",
  "city",
  "postalCode",
  "region",
] as const;

type IssuerField = (typeof ISSUER_FIELDS)[number];
/** The business profile's issuer details; empty when the owner has not saved one. */
export type IssuerDetails = Partial<Pick<BusinessProfile, IssuerField>>;
export type BusinessProfileResponse = Record<IssuerField, string> & { version: number };

function profileResponse(row: BusinessProfile | null | undefined): BusinessProfileResponse {
  const fields = Object.fromEntries(ISSUER_FIELDS.map((field) => [field, row?.[field] ?? ""]));
  return { ...(fields as Record<IssuerField, string>), version: row?.version ?? 0 };
}

/** The business profile row, or null before the owner saves one: the one reader of the issuer details. */
export async function findProfile(db: LocalDb) {
  const [row] = await db
    .select()
    .from(businessProfile)
    .limit(1);
  return row ?? null;
}

const getBusinessProfile = defineHandler(async ({ db, session }) =>
  profileResponse(await findProfile(db)));

const saveBusinessProfile = defineHandler(async ({ pool, session, args }) => {
  return runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const values = Object.fromEntries(
        ISSUER_FIELDS.map((field) => [field, String(args[field] ?? "").trim() || null]),
      ) as Record<IssuerField, string | null>;
      const before = await findProfile(tx);
      const now = Date.now();
      if (before) {
        await updateSingleton(tx, businessProfile, before, expectedVersion, values);
      } else {
        await tx.insert(businessProfile).values({ createdAt: now, ...values });
      }
      const saved = await findProfile(tx);
      await logEntityActivity(
        { db: tx, session, args },
        { action: before ? "update" : "create", entityType: "business_profile", before, after: saved },
      );
      return { result: profileResponse(saved)};
    },
  );
});

export const businessProfileHandlers = {
  "businessProfile.getBusinessProfile": getBusinessProfile,
  "businessProfile.saveBusinessProfile": saveBusinessProfile,
} satisfies RpcTable<LocalRpcHandler>;
