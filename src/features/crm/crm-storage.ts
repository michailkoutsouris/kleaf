// Client data layer for CRM-lite. Reads via useRpcQuery(api.crm.*); writes
// are awaited RPC mutations with a fresh clientMutationId; the one refresh
// rule (query-client.ts) refreshes the reads.
import { rpcMutation } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { LEAD_ACTIVITY_KINDS, LEAD_STAGES } from "@/shared/vocabularies";
import { api, type RpcResult } from "@/lib/rpc-api";

export type LeadStage = EnumValue<typeof LEAD_STAGES>;
export type LeadActivityKind = EnumValue<typeof LEAD_ACTIVITY_KINDS>;

export type LeadRecord = RpcResult<"crm.listLeads">[number];

export type LeadActivityRecord = RpcResult<"crm.listActivities">[number];

export interface LeadSavePayload {
  /** An edit: the version the record was opened at. */
  version?: number;
  id?: string;
  title: string;
  customerId?: string | null;
  contactName?: string;
  companyName?: string;
  phone?: string;
  email?: string;
  source?: string;
  valueEstimate?: number | null;
  nextFollowUpAt?: string | null;
  notes?: string;
}


export async function saveLead({ version, ...input }: LeadSavePayload): Promise<LeadRecord> {
  const saved = await rpcMutation(api.crm.upsertLead, {
    ...input,
    ...(version != null ? { expectedVersion: version } : {}),
  });
  return saved;
}

export async function updateLeadStage(
  id: string,
  version: number | undefined,
  stage: LeadStage,
  lostReason?: string,
): Promise<LeadRecord> {
  const saved = await rpcMutation(api.crm.updateLeadStage, {
    id,
    expectedVersion: version,
    stage,
    lostReason,
  });
  return saved;
}

export async function addLeadActivity(
  leadId: string,
  /** The lead's version: an activity moves the lead's last-touched time. */
  version: number | undefined,
  kind: Exclude<LeadActivityKind, "stage_change">,
  body: string,
  happenedAt: number,
): Promise<LeadActivityRecord> {
  const saved = await rpcMutation(api.crm.addActivity, {
    leadId,
    expectedVersion: version,
    kind,
    body,
    happenedAt,
  });
  return saved;
}

export async function convertLead(id: string, version: number | undefined): Promise<LeadRecord & { customerId: string }> {
  const saved = await rpcMutation(api.crm.convertLead, {
    id,
    expectedVersion: version,
  });
  return saved;
}

export async function deleteLead(id: string): Promise<void> {
  await rpcMutation(api.crm.deleteLead, {
    id,
  });
}
