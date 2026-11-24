import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import {
  PremiumFeatureBadge,
  usePremiumFeatureAccess,
} from "@/components/billing/PremiumFeatureBadge";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  PaperPlaneRight,
  Paperclip,
  Loader2,
  X,
  FileText,
} from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import { useSmoothText } from "@/components/bro/useSmoothText";
import {
  applyBroIngest,
  createBroIngest,
  fetchBroConversation,
  stepBroIngest,
  streamBroChat,
  streamBroConfirm,
  uploadBroFile,
  type BroAttachment,
  type BroEvent,
  type BroIngestDecisions,
  type BroIngestJob,
  type BroProposedAction,
  type BroToolEnd,
  type BroToolStart,
} from "@/lib/bro-client";
import { queryClient } from "@/lib/query-client";
import { BroToolCard } from "@/components/bro/BroToolCard";
import { BroConfirmCard } from "@/components/bro/BroConfirmCard";
import { BroIngestCard } from "@/components/bro/BroIngestCard";
import { reconstructTurns } from "@/components/bro/reconstructTurns";

// More than this many attachments switches from inline reading (the model sees
// the documents directly) to the bulk-ingest pipeline (per-file extraction,
// consolidated preview, one approval).
const INLINE_FILE_LIMIT = 5;
const MAX_UPLOAD_FILES = 40;

// Minimal inline formatting for assistant text: **bold** and `code`. Built as
// React nodes (never innerHTML), so model output can't inject markup. Lists
// and paragraphs read fine through whitespace-pre-wrap as-is.
const renderInline = (text: string): React.ReactNode[] => {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g;
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(pattern)) {
    const idx = m.index ?? 0;
    if (idx > last) nodes.push(text.slice(last, idx));
    const token = m[0];
    if (token.startsWith("**")) {
      nodes.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    last = idx + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
};

// Persistent "working" indicator — three bouncing dots + a label. Shown for the
// whole time B.R.O. is streaming a turn (before text, between tool calls, and
// while waiting on the model), so the agent never looks frozen mid-task.
function BroThinking({ label }: { label?: string }) {
  return (
    <div
      className="flex items-center gap-2 text-xs text-muted-foreground"
      aria-live="polite"
    >
      <span className="flex gap-1">
        {[0, 160, 320].map((delay) => (
          <span
            key={delay}
            className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/70"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </span>
      {label ?? t("B.R.O. is working…")}
    </div>
  );
}

// ── Markdown tables ───────────────────────────────────────────────────────
// Assistant replies often include GFM pipe tables (e.g. line-item breakdowns).
// We split the text into plain-text and table blocks so tables render as real
// <table>s instead of raw pipe soup. Anything that isn't a well-formed table
// (a header row immediately followed by a delimiter row) stays plain text, so a
// half-streamed table just degrades to text until its delimiter arrives.
type MarkdownBlock =
  | { type: "text"; text: string }
  | { type: "table"; header: string[]; rows: string[][] };

// Split one table row into trimmed cells (leading/trailing pipes optional).
const splitTableRow = (line: string): string[] => {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((cell) => cell.trim());
};

// A delimiter row separates the header from the body: pipes + cells of only
// dashes/colons (e.g. `|---|:--:|`). The pipe requirement avoids treating a
// plain `---` horizontal rule as a table.
const isTableDelimiter = (line: string): boolean => {
  if (!line.includes("|")) return false;
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{1,}:?$/.test(cell));
};

const parseMarkdownBlocks = (text: string): MarkdownBlock[] => {
  const lines = text.split("\n");
  const blocks: MarkdownBlock[] = [];
  let buffer: string[] = [];
  const flushText = () => {
    if (buffer.length) {
      blocks.push({ type: "text", text: buffer.join("\n") });
      buffer = [];
    }
  };
  for (let i = 0; i < lines.length; ) {
    if (
      lines[i].includes("|") &&
      i + 1 < lines.length &&
      isTableDelimiter(lines[i + 1])
    ) {
      flushText();
      const header = splitTableRow(lines[i]);
      const rows: string[][] = [];
      i += 2; // skip header + delimiter
      while (
        i < lines.length &&
        lines[i].includes("|") &&
        !isTableDelimiter(lines[i])
      ) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", header, rows });
    } else {
      buffer.push(lines[i]);
      i += 1;
    }
  }
  flushText();
  return blocks;
};

function MarkdownTable({
  header,
  rows,
}: {
  header: string[];
  rows: string[][];
}) {
  const cols = header.length;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {header.map((cell, i) => (
            <TableHead key={i}>{renderInline(cell)}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, ri) => (
          <TableRow key={ri}>
            {Array.from({ length: cols }).map((_, ci) => (
              <TableCell key={ci}>{renderInline(row[ci] ?? "")}</TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

// Assistant text with a smooth typewriter reveal + a soft caret while live.
function AssistantText({
  text,
  streaming,
}: {
  text: string;
  streaming: boolean;
}) {
  const shown = useSmoothText(text, streaming);
  const blocks = useMemo(() => parseMarkdownBlocks(shown), [shown]);
  const caret = streaming && shown.length < text.length;
  const lastIsText =
    blocks.length > 0 && blocks[blocks.length - 1].type === "text";
  return (
    <div className="space-y-2 text-sm leading-relaxed text-foreground">
      {blocks.map((block, i) =>
        block.type === "table" ? (
          <MarkdownTable key={i} header={block.header} rows={block.rows} />
        ) : (
          <div key={i} className="whitespace-pre-wrap">
            {renderInline(block.text)}
            {caret && i === blocks.length - 1 ? (
              <span className="ml-0.5 inline-block h-3.5 w-[2px] -translate-y-[1px] animate-pulse rounded bg-foreground/70 align-middle" />
            ) : null}
          </div>
        ),
      )}
      {caret && !lastIsText ? (
        <span className="inline-block h-3.5 w-[2px] animate-pulse rounded bg-foreground/70 align-middle" />
      ) : null}
    </div>
  );
}

// One rendered chat item. Assistant turns accumulate streamed text and the
// tool cards produced along the way.
interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  tools: Array<{ start: BroToolStart; end?: BroToolEnd }>;
  streaming?: boolean;
  error?: string;
  // Write actions B.R.O. proposed on this turn, awaiting the user's decision.
  proposal?: { actions: BroProposedAction[]; decided: boolean };
  // Files that were attached to this user message.
  attachments?: BroAttachment[];
  // Bulk-import job rendered on this turn (id into the jobs map).
  jobId?: string;
}

// Empty-state prompts advertise the multi-step work B.R.O. can orchestrate
// (each runs through the confirmed-write tools), not just simple look-ups.
const SUGGESTIONS = [
  "Add a new supplier and log a paid bill from an invoice",
  "Add these products to inventory and set their selling prices",
  "Record a customer sale with several items and issue its invoice",
  "Import a batch of receipts and post the suppliers, stock and bills",
];

export interface BroChatHandle {
  /** Reset to a blank conversation (the navbar "New chat" action). */
  startNewChat: () => void;
  /** Load a past conversation into the chat (history dock selection). */
  openConversation: (id: string) => void;
}

interface BroChatPanelProps {
  /** Fired whenever the active conversation changes — a reply landed, a past
   *  chat was opened, or a new chat was started — so the page can refresh its
   *  history list + metric tiles and highlight the current row. Receives the
   *  current conversation id, or undefined for a fresh chat. */
  onConversationsChanged?: (currentId: string | undefined) => void;
}

// Rendered plainly inside the /bro page (ServicePageShell provides the header,
// subtitle and metric tiles; the page owns the history dock + navbar actions).
// The panel exposes new-chat / open-conversation imperatively via its ref.
export const BroChatPanel = forwardRef<BroChatHandle, BroChatPanelProps>(
  function BroChatPanel({ onConversationsChanged }, ref) {
    const { toast } = useToast();
    const { hasFeature, isResolved: entitlementsResolved } = usePremiumFeatureAccess();
    const [turns, setTurns] = useState<ChatTurn[]>([]);
    const [input, setInput] = useState("");
    const [busy, setBusy] = useState(false);
    const [pendingFiles, setPendingFiles] = useState<BroAttachment[]>([]);
    const [uploading, setUploading] = useState(false);
    const conversationId = useRef<string | undefined>(undefined);
    const abortRef = useRef<AbortController | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const bottomRef = useRef<HTMLDivElement>(null);

    // Publish conversation changes to the page (history dock + tiles) without
    // coupling the imperative handlers to the callback's identity.
    const changedRef = useRef(onConversationsChanged);
    useEffect(() => {
      changedRef.current = onConversationsChanged;
    });
    const notifyChanged = useCallback(() => {
      changedRef.current?.(conversationId.current);
    }, []);

    const startNewChat = useCallback(() => {
      abortRef.current?.abort();
      conversationId.current = undefined;
      setTurns([]);
      setPendingFiles([]);
      setInput("");
      setBusy(false);
      notifyChanged();
    }, [notifyChanged]);

    const openConversation = useCallback(
      async (id: string) => {
        abortRef.current?.abort();
        setBusy(true);
        try {
          const loaded = await fetchBroConversation(id);
          if (loaded) {
            conversationId.current = id;
            setTurns(reconstructTurns(loaded));
          }
        } finally {
          setBusy(false);
          notifyChanged();
        }
      },
      [notifyChanged],
    );

    useImperativeHandle(ref, () => ({ startNewChat, openConversation }), [
      startNewChat,
      openConversation,
    ]);

    const onFilesPicked = async (list: FileList | null) => {
      if (!list || list.length === 0) return;
      const files = [...list].slice(0, MAX_UPLOAD_FILES - pendingFiles.length);
      setUploading(true);
      try {
        for (const file of files) {
          const uploaded = await uploadBroFile(file);
          setPendingFiles((prev) => [...prev, uploaded]);
        }
      } catch (err) {
        toast({
          title: t("Couldn't attach file"),
          description:
            err instanceof Error ? err.message : t("Please try again."),
          variant: "destructive",
        });
      } finally {
        setUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    };

    const scrollToBottom = useCallback(() => {
      requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView({ block: "end" });
      });
    }, []);

    useEffect(() => scrollToBottom(), [turns, scrollToBottom]);

    // Grow the composer with its content up to ~half the viewport (capped by the
    // max-h class, after which it scrolls internally instead of pushing further).
    useEffect(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }, [input]);

    useEffect(() => {
      return () => abortRef.current?.abort();
    }, []);

    // Consume an SSE stream (from either /chat or /confirm) into a fresh
    // assistant turn. `run` is the transport call bound to an onEvent handler.
    const consumeStream = useCallback(
      async (
        run: (
          onEvent: (e: BroEvent) => void,
          signal: AbortSignal,
        ) => Promise<void>,
      ) => {
        const assistantId = `a-${Date.now()}`;
        setTurns((prev) => [
          ...prev,
          {
            id: assistantId,
            role: "assistant",
            text: "",
            tools: [],
            streaming: true,
          },
        ]);
        const controller = new AbortController();
        abortRef.current = controller;

        const patch = (fn: (turn: ChatTurn) => ChatTurn) =>
          setTurns((prev) =>
            prev.map((tn) => (tn.id === assistantId ? fn(tn) : tn)),
          );

        const onEvent = (event: BroEvent) => {
          switch (event.type) {
            case "meta":
              conversationId.current = event.conversationId;
              break;
            case "text":
              patch((tn) => ({ ...tn, text: tn.text + event.delta }));
              break;
            case "text_reset":
              // A step was retried after a transient failure — drop the partial
              // text from the failed attempt so it isn't shown twice.
              patch((tn) => ({ ...tn, text: "" }));
              break;
            case "tool_start":
              patch((tn) => ({
                ...tn,
                tools: [...tn.tools, { start: event.tool }],
              }));
              break;
            case "tool_end":
              patch((tn) => ({
                ...tn,
                tools: tn.tools.map((row) =>
                  row.start.id === event.tool.id
                    ? { ...row, end: event.tool }
                    : row,
                ),
              }));
              break;
            case "confirm":
              patch((tn) => ({
                ...tn,
                proposal: { actions: event.actions, decided: false },
              }));
              break;
            case "error":
              patch((tn) => ({ ...tn, error: event.message }));
              break;
            case "done":
              patch((tn) => ({ ...tn, streaming: false }));
              break;
          }
        };

        try {
          await run(onEvent, controller.signal);
        } catch (err) {
          if (!controller.signal.aborted) {
            patch((tn) => ({
              ...tn,
              streaming: false,
              error:
                err instanceof Error
                  ? err.message
                  : t("B.R.O. failed to respond."),
            }));
          }
        } finally {
          patch((tn) => ({ ...tn, streaming: false }));
          setBusy(false);
          // Writes mutate server data; refresh the cache so the app reflects them.
          queryClient.invalidateQueries();
          // Let the page refresh its history list + tiles after a reply lands.
          notifyChanged();
        }
      },
      [notifyChanged],
    );

    // ── bulk-import jobs (more than INLINE_FILE_LIMIT attachments) ────────────
    const [jobs, setJobs] = useState<Record<string, BroIngestJob>>({});
    const [jobBusy, setJobBusy] = useState(false);
    const mountedRef = useRef(true);
    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    const runIngest = useCallback(
      async (text: string, attachments: BroAttachment[]) => {
        try {
          const jobId = await createBroIngest({
            conversationId: conversationId.current,
            instruction: text,
            files: attachments,
          });
          setTurns((prev) => [
            ...prev,
            { id: `j-${jobId}`, role: "assistant", text: "", tools: [], jobId },
          ]);
          // Step until extraction completes; each call is one bounded request.
          for (let i = 0; i < 200 && mountedRef.current; i++) {
            const job = await stepBroIngest(jobId);
            setJobs((prev) => ({ ...prev, [jobId]: job }));
            if (job.status !== "extracting") break;
          }
        } catch (err) {
          toast({
            title: t("Bulk import failed"),
            description:
              err instanceof Error ? err.message : t("Please try again."),
            variant: "destructive",
          });
        }
      },
      [toast],
    );

    const applyJob = useCallback(
      async (jobId: string, decisions: BroIngestDecisions) => {
        setJobBusy(true);
        try {
          const job = await applyBroIngest(jobId, decisions);
          setJobs((prev) => ({ ...prev, [jobId]: job }));
        } catch (err) {
          toast({
            title: t("Bulk import failed"),
            description:
              err instanceof Error ? err.message : t("Please try again."),
            variant: "destructive",
          });
        } finally {
          setJobBusy(false);
          queryClient.invalidateQueries();
        }
      },
      [toast],
    );

    const send = useCallback(
      async (message: string) => {
        const text = message.trim();
        if (!text || busy || uploading) return;
        const attachments = pendingFiles;
        if (
          attachments.length > INLINE_FILE_LIMIT &&
          entitlementsResolved &&
          !hasFeature("bulkIngest")
        ) {
          toast({
            title: t("Bulk B.R.O. ingest"),
            description: t("Upgrade to unlock"),
            variant: "destructive",
          });
          return;
        }
        setInput("");
        setPendingFiles([]);
        setTurns((prev) => [
          ...prev,
          {
            id: `u-${Date.now()}`,
            role: "user",
            text,
            tools: [],
            attachments: attachments.length > 0 ? attachments : undefined,
          },
        ]);
        if (attachments.length > INLINE_FILE_LIMIT) {
          await runIngest(text, attachments);
          return;
        }
        setBusy(true);
        await consumeStream((onEvent, signal) =>
          streamBroChat(
            {
              conversationId: conversationId.current,
              message: text,
              attachments,
              signal,
            },
            onEvent,
          ),
        );
      },
      [
        busy,
        uploading,
        pendingFiles,
        entitlementsResolved,
        hasFeature,
        toast,
        consumeStream,
        runIngest,
      ],
    );

    // Approve/decline a proposal, then stream B.R.O.'s follow-up.
    const decide = useCallback(
      async (turnId: string, decisions: Record<string, boolean>) => {
        if (busy || !conversationId.current) return;
        setBusy(true);
        setTurns((prev) =>
          prev.map((tn) =>
            tn.id === turnId && tn.proposal
              ? { ...tn, proposal: { ...tn.proposal, decided: true } }
              : tn,
          ),
        );
        const convId = conversationId.current;
        await consumeStream((onEvent, signal) =>
          streamBroConfirm(
            { conversationId: convId, decisions, signal },
            onEvent,
          ),
        );
      },
      [busy, consumeStream],
    );

    const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        void send(input);
      }
    };

    const empty = turns.length === 0;
    // The composer is locked while B.R.O. is working, and also while a write
    // proposal is awaiting the user's decision (they should use the Approve /
    // Decline buttons, not type past it).
    const awaitingDecision = turns.some(
      (tn) => tn.proposal && !tn.proposal.decided,
    );
    const locked = busy || uploading || awaitingDecision;
    const composerPlaceholder = busy
      ? t("B.R.O. is working…")
      : awaitingDecision
        ? t("Approve or decline above to continue")
        : t("Ask B.R.O. anything about your business…");

    return (
      <div className="flex min-h-[70vh] flex-col">
        {/* Messages flow in the page scroll; the sticky composer keeps itself at
          the bottom of the screen while the header + tiles scroll away above. */}
        <div className="flex-1 space-y-4 pb-4">
          {empty ? (
            <div className="mx-auto max-w-xl space-y-4 py-10 text-center">
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  {t("Ask B.R.O. about your business")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t(
                    "I can look up your customers, stock, sales, invoices and more.",
                  )}
                </p>
              </div>
              <div className="mx-auto flex max-w-md flex-col gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(t(s))}
                    className="rounded-md border border-border px-3 py-2 text-left text-xs text-foreground transition-colors hover:border-border-strong/70 hover:bg-muted/50"
                  >
                    {t(s)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            turns.map((turn) => (
              <div
                key={turn.id}
                className={cn(
                  "flex",
                  turn.role === "user" ? "justify-end" : "justify-start",
                )}
              >
                <div
                  className={cn(
                    "max-w-[88%] space-y-2",
                    turn.role === "user" &&
                      "rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-primary-foreground",
                    turn.role === "assistant" && "w-full",
                  )}
                >
                  {turn.attachments?.length ? (
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {turn.attachments.map((a) => (
                        <span
                          key={a.key}
                          className="inline-flex max-w-full items-center gap-1 rounded-md bg-primary-foreground/15 px-2 py-1 text-[0.7rem]"
                        >
                          <FileText className="h-3 w-3 shrink-0" />
                          <span className="truncate">{a.name}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {turn.tools.length > 0 ? (
                    <div className="space-y-1.5">
                      {turn.tools.map((row) => (
                        <BroToolCard
                          key={row.start.id}
                          tool={row.end ?? row.start}
                          done={!!row.end}
                        />
                      ))}
                    </div>
                  ) : null}
                  {turn.text ? (
                    turn.role === "assistant" ? (
                      <AssistantText
                        text={turn.text}
                        streaming={!!turn.streaming}
                      />
                    ) : (
                      <div className="whitespace-pre-wrap">{turn.text}</div>
                    )
                  ) : null}
                  {turn.proposal ? (
                    <BroConfirmCard
                      actions={turn.proposal.actions}
                      decided={turn.proposal.decided}
                      onDecision={(decisions) =>
                        void decide(turn.id, decisions)
                      }
                    />
                  ) : null}
                  {turn.jobId && jobs[turn.jobId] ? (
                    <BroIngestCard
                      job={jobs[turn.jobId]}
                      busy={jobBusy}
                      onApply={(decisions) =>
                        void applyJob(turn.jobId!, decisions)
                      }
                    />
                  ) : null}
                  {turn.role === "assistant" &&
                  turn.streaming &&
                  !turn.proposal ? (
                    <BroThinking
                      label={
                        turn.tools.some((row) => !row.end)
                          ? t("B.R.O. is looking things up…")
                          : turn.text
                            ? t("B.R.O. is working…")
                            : t("B.R.O. is thinking…")
                      }
                    />
                  ) : null}
                  {turn.error ? (
                    <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                      {turn.error}
                    </p>
                  ) : null}
                </div>
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        {/* Composer — sticky at the bottom of the screen. The textarea grows with
          its content up to ~half the viewport, then scrolls internally. Attach
          sits at the bottom-left corner, Send at the bottom-right. */}
        <div className="sticky bottom-0 z-10 bg-background pb-3 pt-2">
          {pendingFiles.length > 0 ? (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {pendingFiles.map((a) => (
                <span
                  key={a.key}
                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-1 text-[0.7rem] text-foreground"
                >
                  <FileText className="h-3 w-3 shrink-0 text-muted-foreground" />
                  <span className="max-w-40 truncate">{a.name}</span>
                  <button
                    type="button"
                    aria-label={t("Remove attachment")}
                    className="text-muted-foreground transition-colors hover:text-foreground"
                    onClick={() =>
                      setPendingFiles((prev) =>
                        prev.filter((p) => p.key !== a.key),
                      )
                    }
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.csv,.tsv,.txt,.md,.xlsx,.xls,application/pdf,image/png,image/jpeg,image/webp,image/gif,text/csv,text/plain,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            multiple
            className="hidden"
            onChange={(e) => void onFilesPicked(e.target.files)}
          />
          <div className="rounded-lg border border-border bg-card shadow-sm focus-within:border-border-strong/70">
            <Textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={composerPlaceholder}
              rows={1}
              className="max-h-[50vh] min-h-[var(--control-h)] w-full resize-none border-0 bg-transparent px-3.5 py-3 shadow-none focus-visible:ring-0 disabled:opacity-60"
              disabled={locked}
            />
            <div className="flex items-center justify-between gap-2 px-2 pb-2">
              <div className="flex min-w-0 items-center gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="shrink-0"
                  aria-label={t("Attach files")}
                  title={t("Attach files")}
                  disabled={locked || pendingFiles.length >= MAX_UPLOAD_FILES}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Paperclip className="h-4 w-4" />
                  )}
                </Button>
                <PremiumFeatureBadge feature="bulkIngest" className="max-sm:text-[0.62rem]" />
              </div>
              <Button
                type="button"
                size="icon"
                className="shrink-0"
                aria-label={t("Send")}
                disabled={locked || !input.trim()}
                onClick={() => void send(input)}
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PaperPlaneRight className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>
          <p className="mt-1.5 px-1 text-center text-[0.68rem] text-muted-foreground">
            {t(
              "B.R.O. can only see this organization's data. It can make mistakes — double-check important results.",
            )}
          </p>
        </div>
      </div>
    );
  },
);
