// B.R.O. client transport. Streams the /api/bro/chat SSE response and yields
// typed events. Uses fetch + ReadableStream (not EventSource, which can't POST
// or send cookies cross-path reliably); same-origin so the session cookie flows.

import { t } from "@/lib/i18n";

export interface BroToolStart {
  id: string;
  name: string;
  input: Record<string, unknown>;
}
export interface BroToolEnd {
  id: string;
  name: string;
  ok: boolean;
  result: unknown;
  mutates?: boolean;
  declined?: boolean;
}
export interface BroProposedAction {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export type BroEvent =
  | { type: "meta"; conversationId: string }
  | { type: "text"; delta: string }
  | { type: "text_reset" }
  | { type: "tool_start"; tool: BroToolStart }
  | { type: "tool_end"; tool: BroToolEnd }
  | { type: "confirm"; actions: BroProposedAction[] }
  | { type: "error"; message: string }
  | { type: "done"; stopped: string };

export interface BroStatus {
  enabled: boolean;
  role?: string;
  plan?: string;
  paused?: boolean;
  credits?: {
    allowance: number | null;
    topupRemaining: number;
    remaining: number | null;
    used: number;
    periodEnd: number | null;
  };
}

export async function fetchBroStatus(): Promise<BroStatus> {
  try {
    const res = await fetch("/api/bro/status", { credentials: "include" });
    if (!res.ok) return { enabled: false };
    return (await res.json()) as BroStatus;
  } catch {
    return { enabled: false };
  }
}

export interface BroConversationSummary {
  id: string;
  title: string | null;
  updatedAt: number;
  createdAt: number;
  awaitingConfirm: boolean;
  inProgress: boolean;
}

export async function fetchBroConversations(): Promise<BroConversationSummary[]> {
  const res = await fetch("/api/bro/conversations", { credentials: "include" });
  if (!res.ok) return [];
  const body = (await res.json()) as { conversations?: BroConversationSummary[] };
  return body.conversations ?? [];
}

interface StoredMessage {
  role: "user" | "assistant";
  content: Array<Record<string, unknown>>;
  createdAt: number;
}

export interface BroLoadedConversation {
  messages: StoredMessage[];
  pending: { actions?: Array<{ id: string; name: string; input: Record<string, unknown> }> } | null;
}

export async function fetchBroConversation(id: string): Promise<BroLoadedConversation | null> {
  const res = await fetch(`/api/bro/conversations/${id}/messages`, { credentials: "include" });
  if (!res.ok) return null;
  return (await res.json()) as BroLoadedConversation;
}

/**
 * Send a message and stream B.R.O.'s reply. `onEvent` is called for every SSE
 * event as it arrives. Resolves when the stream closes. Pass an AbortSignal to
 * cancel mid-turn.
 */
export interface BroAttachment {
  key: string;
  name: string;
  mime: string;
  size: number;
}

/** Upload one file for B.R.O. to read; returns the reference to attach. */
export async function uploadBroFile(file: File): Promise<BroAttachment> {
  const res = await fetch("/api/bro/upload", {
    method: "POST",
    credentials: "include",
    headers: {
      "content-type": file.type || "application/octet-stream",
      "x-file-name": encodeURIComponent(file.name),
    },
    body: file,
  });
  const body = (await res.json().catch(() => ({}))) as BroAttachment & { error?: string };
  if (!res.ok) throw new Error(body.error || t("Upload failed"));
  return body;
}

// ── Bulk ingestion ──────────────────────────────────────────────────────────
export interface BroJobFile {
  key: string;
  name: string;
  mime: string;
  size: number;
  status: "pending" | "extracted" | "failed";
  error?: string;
}
export interface BroPlanSupplier {
  ref: string;
  action: "create" | "reuse";
  name: string;
  taxId?: string | null;
  existingId?: string;
}
export interface BroPlanBill {
  idx: number;
  supplierRef: string;
  docNumber?: string | null;
  date: string;
  amount: number;
  status: string;
  fileName: string;
  duplicate?: boolean;
}
export interface BroPlanItem {
  idx: number;
  action: "create" | "restock";
  sku?: string | null;
  name: string;
  quantity: number;
  unitCost?: number | null;
}
export interface BroIngestJob {
  id: string;
  status: "extracting" | "ready" | "applying" | "done" | "failed" | "cancelled";
  files: BroJobFile[];
  plan?: {
    suppliers: BroPlanSupplier[];
    bills: BroPlanBill[];
    items: BroPlanItem[];
    warnings: string[];
  } | null;
  result?: {
    suppliers: Array<{ ref: string; name: string; ok: boolean; id?: string; skipped?: boolean; error?: string }>;
    bills: Array<{ idx: number; fileName: string; ok: boolean; id?: string; skipped?: boolean; error?: string }>;
    items: Array<{ idx: number; name: string; ok: boolean; id?: string; skipped?: boolean; error?: string }>;
  } | null;
}

async function jsonPost<T>(path: string, payload: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload ?? {}),
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error((body as { error?: string }).error || t("Request failed"));
  return body;
}

export async function createBroIngest(params: {
  conversationId?: string;
  instruction: string;
  files: BroAttachment[];
}): Promise<string> {
  const body = await jsonPost<{ jobId: string }>("/api/bro/ingest", params);
  return body.jobId;
}

export async function stepBroIngest(jobId: string): Promise<BroIngestJob> {
  const body = await jsonPost<{ job: BroIngestJob }>(`/api/bro/ingest/${jobId}/step`, {});
  return body.job;
}

export interface BroIngestDecisions {
  suppliers?: Record<string, boolean>;
  bills?: Record<number, boolean>;
  items?: Record<number, boolean>;
}

export async function applyBroIngest(
  jobId: string,
  decisions: BroIngestDecisions,
): Promise<BroIngestJob> {
  const body = await jsonPost<{ job: BroIngestJob }>(`/api/bro/ingest/${jobId}/apply`, { decisions });
  return body.job;
}

export async function streamBroChat(
  params: {
    conversationId?: string;
    message: string;
    attachments?: BroAttachment[];
    signal?: AbortSignal;
  },
  onEvent: (event: BroEvent) => void,
): Promise<void> {
  await streamSse(
    "/api/bro/chat",
    {
      conversationId: params.conversationId,
      message: params.message,
      attachments: params.attachments?.map((a) => ({ key: a.key, name: a.name })),
    },
    params.signal,
    onEvent,
  );
}

/** Approve/decline B.R.O.'s proposed write actions; streams the follow-up. */
export async function streamBroConfirm(
  params: {
    conversationId: string;
    decisions: Record<string, boolean>;
    signal?: AbortSignal;
  },
  onEvent: (event: BroEvent) => void,
): Promise<void> {
  await streamSse(
    "/api/bro/confirm",
    { conversationId: params.conversationId, decisions: params.decisions },
    params.signal,
    onEvent,
  );
}

async function streamSse(
  path: string,
  payload: Record<string, unknown>,
  signal: AbortSignal | undefined,
  onEvent: (event: BroEvent) => void,
): Promise<void> {
  const res = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok || !res.body) {
    let message = t("B.R.O. is unavailable.");
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      /* non-JSON error */
    }
    onEvent({ type: "error", message });
    onEvent({ type: "done", stopped: "error" });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const dispatch = (rawEvent: string) => {
    // One SSE record: lines of `event:` / `data:`.
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of rawEvent.split("\n")) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) return;
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(dataLines.join("\n"));
    } catch {
      return;
    }
    switch (eventName) {
      case "meta":
        onEvent({ type: "meta", conversationId: String(data.conversationId) });
        break;
      case "text":
        onEvent({ type: "text", delta: String(data.delta ?? "") });
        break;
      case "text_reset":
        onEvent({ type: "text_reset" });
        break;
      case "tool_start":
        onEvent({ type: "tool_start", tool: data as unknown as BroToolStart });
        break;
      case "tool_end":
        onEvent({ type: "tool_end", tool: data as unknown as BroToolEnd });
        break;
      case "confirm":
        onEvent({
          type: "confirm",
          actions: (data.actions as BroProposedAction[]) ?? [],
        });
        break;
      case "error":
        onEvent({ type: "error", message: String(data.message ?? "Error") });
        break;
      case "done":
        onEvent({ type: "done", stopped: String(data.stopped ?? "end") });
        break;
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    // SSE records are separated by a blank line.
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const record = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      if (record.trim()) dispatch(record);
    }
  }
}
