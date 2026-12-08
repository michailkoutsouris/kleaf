// Client data layer for CRM-lite. Reads via useRpcQuery(api.crm.*); writes
// are awaited RPC mutations with a fresh clientMutationId; the one refresh
// rule (query-client.ts) refreshes the reads.
import { createClientMutationId, rpcMutation } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { LEAD_ACTIVITY_KINDS, LEAD_STAGES } from "@/shared/vocabularies";
import { api } from "@/lib/rpc-api";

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


export async function saveLead({ version, ...input }: LeadSavePayload): Promise<LeadRecord> {
  const saved = await rpcMutation<LeadRecord>(api.crm.upsertLead, {
    ...input,
    ...(version != null ? { expectedVersion: version } : {}),
    clientMutationId: createClientMutationId(),
  });
  return saved;
}

export async function updateLeadStage(
  id: string,
  stage: LeadStage,
  lostReason?: string,
): Promise<LeadRecord> {
  const saved = await rpcMutation<LeadRecord>(api.crm.updateLeadStage, {
    id,
    stage,
    lostReason,
    clientMutationId: createClientMutationId(),
  });
  return saved;
}

export async function addLeadActivity(
  leadId: string,
  kind: Exclude<LeadActivityKind, "stage_change">,
  body: string,
  happenedAt: number,
): Promise<LeadActivityRecord> {
  const saved = await rpcMutation<LeadActivityRecord>(api.crm.addActivity, {
    leadId,
    kind,
    body,
    happenedAt,
    clientMutationId: createClientMutationId(),
  });
  return saved;
}

export async function convertLead(id: string): Promise<LeadRecord & { customerId: string }> {
  const saved = await rpcMutation<LeadRecord & { customerId: string }>(api.crm.convertLead, {
    id,
    clientMutationId: createClientMutationId(),
  });
  return saved;
}

export async function deleteLead(id: string): Promise<void> {
  await rpcMutation(api.crm.deleteLead, {
    id,
    clientMutationId: createClientMutationId(),
  });
}
