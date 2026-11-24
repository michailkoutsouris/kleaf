// Client data layer for customer share-links. Link management is normal
// authed RPC; the public share page talks to /api/share/* directly (no
// session — the token is the capability).
import { t } from "@/lib/i18n";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";

export interface ShareLinkRecord {
  id: string; // SHL-
  token: string;
  url: string; // /share/<token>
  entityType: "quote" | "invoice";
  entityId: string;
  expiresAt: number | null;
  revokedAt: number | null;
  lastViewedAt: number | null;
  viewCount: number;
  createdAt: number;
}

export async function createShareLink(
  entityType: "quote" | "invoice",
  entityId: string,
): Promise<ShareLinkRecord> {
  return rpcMutation<ShareLinkRecord>(rpcApi.share.createLink, {
    entityType,
    entityId,
    clientMutationId: createClientMutationId(),
  });
}

export async function revokeShareLink(id: string): Promise<void> {
  await rpcMutation(rpcApi.share.revokeLink, {
    id,
    clientMutationId: createClientMutationId(),
  });
}

/** Absolute URL for a share link (the SPA route serves it). */
export function shareUrl(link: ShareLinkRecord): string {
  return `${window.location.origin}${link.url}`;
}

// ── public page fetches (no auth) ────────────────────────────────────────────

export interface SharedQuote {
  type: "quote";
  id: string;
  status: string;
  issueDate: string | null;
  validUntil: string | null;
  currency: string;
  customerName: string | null;
  subtotal: number;
  vatAmount: number;
  discountAmount: number;
  total: number;
  notes: string | null;
  items: Array<{
    name: string | null;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    vatRate: number;
    lineTotal: number;
  }>;
}

// The invoice payload mirrors the InvoiceRecord snapshot the PDF renderer
// consumes (issuer/customer snapshots, line items, totals, labels).
export interface SharedInvoice {
  type: "invoice";
  id: string;
  [key: string]: unknown;
}

export type SharedDocument = SharedQuote | SharedInvoice;

export async function fetchSharedDocument(token: string): Promise<SharedDocument> {
  const res = await fetch(`/api/share/${encodeURIComponent(token)}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? t("This link is no longer available"));
  }
  return (await res.json()) as SharedDocument;
}

export async function respondToSharedQuote(
  token: string,
  action: "accept" | "decline",
): Promise<{ status: string; alreadyResponded?: boolean }> {
  const res = await fetch(`/api/share/${encodeURIComponent(token)}/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  });
  const body = (await res.json().catch(() => null)) as
    | { status?: string; error?: string }
    | null;
  if (!res.ok) throw new Error(body?.error ?? t("Something went wrong"));
  return body as { status: string; alreadyResponded?: boolean };
}
