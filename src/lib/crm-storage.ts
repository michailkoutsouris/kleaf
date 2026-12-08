// Client data layer for CRM-lite. Reads via useRpcQuery(api.crm.*); writes
// are awaited RPC mutations (fresh clientMutationId + invalidate).
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { LEAD_ACTIVITY_KINDS, LEAD_STAGES } from "@/shared/vocabularies";

export type LeadStage = EnumValue<typeof LEAD_STAGES>;
export type LeadActivityKind = EnumValue<typeof LEAD_ACTIVITY_KINDS>;

export interface LeadRecord {
  /** The version this record was loaded at: a save on an older one is refused. */
  version?: number;
  id: string; // LED-
  title: string;
  contactName: string | null;
  companyName: string | null;
  phone: string | null;
  email: string | null;
  source: string | null;
  stage: LeadStage;
  valueEstimate: number | null;
  customerId: string | null;
  quoteId: string | null;
  nextFollowUpAt: string | null;
  wonAt: number | null;
  lostAt: number | null;
  lostReason: string | null;
  notes: string | null;
  createdAt: number;
  updatedAt: number | null;
}

export interface LeadActivityRecord {
  id: string; // LDA-
  leadId: string;
  kind: LeadActivityKind;
  body: string | null;
  happenedAt: number;
  createdByUserId: string | null;
  createdAt: number;
}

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

// Every CRM write can change a lead's place in the list, its timeline and the due follow-ups.
const CRM_QUERIES = [rpcApi.crm.listLeads, rpcApi.crm.listActivities, rpcApi.crm.listDueFollowUps, rpcApi.activity.list];

export async function saveLead({ version, ...input }: LeadSavePayload): Promise<LeadRecord> {
  const saved = await rpcMutation<LeadRecord>(rpcApi.crm.upsertLead, {
    ...input,
    ...(version != null ? { expectedVersion: version } : {}),
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(CRM_QUERIES);
  return saved;
}

export async function updateLeadStage(
  id: string,
  stage: LeadStage,
  lostReason?: string,
): Promise<LeadRecord> {
  const saved = await rpcMutation<LeadRecord>(rpcApi.crm.updateLeadStage, {
    id,
    stage,
    lostReason,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(CRM_QUERIES);
  return saved;
}

export async function addLeadActivity(
  leadId: string,
  kind: Exclude<LeadActivityKind, "stage_change">,
  body: string,
  happenedAt: number,
): Promise<LeadActivityRecord> {
  const saved = await rpcMutation<LeadActivityRecord>(rpcApi.crm.addActivity, {
    leadId,
    kind,
    body,
    happenedAt,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(CRM_QUERIES);
  return saved;
}

export async function convertLead(id: string): Promise<LeadRecord & { customerId: string }> {
  const saved = await rpcMutation<LeadRecord & { customerId: string }>(rpcApi.crm.convertLead, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc([...CRM_QUERIES, rpcApi.customers.listCustomers]);
  return saved;
}

export async function deleteLead(id: string): Promise<void> {
  await rpcMutation(rpcApi.crm.deleteLead, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(CRM_QUERIES);
}
