// Client data layer for CRM-lite. Reads via useRpcQuery(api.crm.*); writes
// are awaited RPC mutations (fresh clientMutationId + invalidate).
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";

export type LeadStage = "new" | "contacted" | "offer" | "won" | "lost";
export type LeadActivityKind = "note" | "call" | "email" | "meeting" | "stage_change";

export interface LeadRecord {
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

const LEAD_QUERIES = [rpcApi.crm.listLeads];

export async function saveLead(input: LeadSavePayload): Promise<LeadRecord> {
  const saved = await rpcMutation<LeadRecord>(rpcApi.crm.upsertLead, {
    ...input,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(LEAD_QUERIES);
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
  invalidateRpc([...LEAD_QUERIES, rpcApi.crm.listActivities]);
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
  invalidateRpc([rpcApi.crm.listActivities]);
  return saved;
}

export async function convertLead(id: string): Promise<LeadRecord & { customerId: string }> {
  const saved = await rpcMutation<LeadRecord & { customerId: string }>(rpcApi.crm.convertLead, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc([...LEAD_QUERIES, rpcApi.customers.listCustomers, rpcApi.crm.listActivities]);
  return saved;
}

export async function deleteLead(id: string): Promise<void> {
  await rpcMutation(rpcApi.crm.deleteLead, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(LEAD_QUERIES);
}
