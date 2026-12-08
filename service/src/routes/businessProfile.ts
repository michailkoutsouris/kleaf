// The business profile: the optional issuer details printed on business
// documents. A business file keeps them in one business_profile row.
import { and, eq } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { logEntityActivity } from "../local/activity";
import type { LocalDb } from "../local/database";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
import { businessProfile, type BusinessProfile } from "../local/schema";
import type { LocalRpcHandler } from "./types";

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
export type BusinessProfileResponse = Record<IssuerField, string> & { version: number };

function profileResponse(row: BusinessProfile | null | undefined): BusinessProfileResponse {
  const fields = Object.fromEntries(ISSUER_FIELDS.map((field) => [field, row?.[field] ?? ""]));
  return { ...(fields as Record<IssuerField, string>), version: row?.version ?? 0 };
}

async function findProfile(db: LocalDb) {
  const [row] = await db
    .select()
    .from(businessProfile)
    .limit(1);
  return row ?? null;
}

const getBusinessProfile: LocalRpcHandler = async ({ db, session }) =>
  profileResponse(await findProfile(db));

const saveBusinessProfile: LocalRpcHandler = async ({ pool, session, args }) => {
  return runMutation(
    {
      pool,
      operationName: "businessProfile.saveBusinessProfile",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const values = Object.fromEntries(
        ISSUER_FIELDS.map((field) => [field, String(args[field] ?? "").trim() || null]),
      ) as Record<IssuerField, string | null>;
      const before = await findProfile(tx);
      const now = Date.now();
      if (before) {
        const updated = await tx
          .update(businessProfile)
          .set({
            ...values,
            version: atomicVersionIncrement(businessProfile.version),
            updatedAt: now,
          })
          .where(
            and(
              eq(businessProfile.id, before.id),
              expectedVersion == null ? undefined : eq(businessProfile.version, expectedVersion),
            ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => findProfile(tx),
            safeCurrent: profileResponse,
          });
        }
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
};

export const businessProfileHandlers: Record<string, LocalRpcHandler> = {
  "businessProfile.getBusinessProfile": getBusinessProfile,
  "businessProfile.saveBusinessProfile": saveBusinessProfile,
};

export const businessProfileMutations = ["businessProfile.saveBusinessProfile"];
