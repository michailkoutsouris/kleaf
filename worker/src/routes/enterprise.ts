import type { Env } from "../types";
import { getSql } from "../db/client";
import { allocatePublicId } from "../lib/publicIds";

type EnterpriseLeadArgs = {
  companyName: string;
  contactName?: string | null;
  email: string;
  phone?: string | null;
  message?: string | null;
  seatsEstimate?: number | null;
  orgsEstimate?: number | null;
  source?: string | null;
};

const clean = (value: unknown) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
};

export async function submitEnterpriseLead(
  env: Env,
  args: EnterpriseLeadArgs,
) {
  const sql = getSql(env);
  const now = Date.now();
  const publicId = await allocatePublicId("enterpriseLeads", async (candidate) => {
    const rows = (await sql`
      SELECT 1 FROM enterprise_leads WHERE public_id = ${candidate} LIMIT 1
    `) as Array<unknown>;
    return rows.length > 0;
  });

  await sql`
    INSERT INTO enterprise_leads
      (id, public_id, company_name, contact_name, email, phone, message,
       seats_estimate, orgs_estimate, status, source, created_at, updated_at)
    VALUES
      (${crypto.randomUUID()}, ${publicId}, ${args.companyName.trim()},
       ${clean(args.contactName)}, ${args.email.trim().toLowerCase()},
       ${clean(args.phone)}, ${clean(args.message)}, ${args.seatsEstimate ?? null},
       ${args.orgsEstimate ?? null}, 'new', ${clean(args.source) ?? "pricing"},
       ${now}, ${now})
  `;

  return { ok: true, publicId };
}
