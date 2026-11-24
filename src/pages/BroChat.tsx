import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";

import PageTransition from "@/components/PageTransition";
import {
  BroChatPanel,
  type BroChatHandle,
} from "@/components/bro/BroChatPanel";
import { BroHistoryList, relTime } from "@/components/bro/BroHistoryList";
import { Button } from "@/components/ui/button";
import { MetricTile } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import {
  ServicePageShell,
  NEUTRAL_PAGE_ACCENT,
} from "@/components/services/ServicePageShell";
import { EmptyState } from "@/components/ui/state";
import {
  Bell,
  ChatCircle,
  Gauge,
  History,
  Plus,
  Robot,
  Sparkles,
  X,
} from "@/components/ui/phosphor-icons";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useBro } from "@/context/BroContext";
import {
  fetchBroConversations,
  fetchBroStatus,
  type BroConversationSummary,
  type BroStatus,
} from "@/lib/bro-client";
import { t } from "@/lib/i18n";

/**
 * Full-page B.R.O. surface. Rendered in the standard operation-page format
 * (neutral Dashboard accent, header/subtitle, four metric tiles) with the
 * conversation flowing plainly on the page and a sticky composer at the bottom
 * of the screen. Recent chats live in a full-height right rail (like the old
 * B.R.O. dock) toggled from the navbar — the panel exposes new-chat /
 * open-conversation through its ref.
 */
export default function BroChat() {
  const { enabled } = useBro();
  const panelRef = useRef<BroChatHandle>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [conversations, setConversations] = useState<BroConversationSummary[]>(
    [],
  );
  const [historyLoading, setHistoryLoading] = useState(false);
  const [currentId, setCurrentId] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<BroStatus | null>(null);

  const refreshConversations = useCallback(async () => {
    setHistoryLoading(true);
    try {
      setConversations(await fetchBroConversations());
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const refreshStatus = useCallback(() => {
    void fetchBroStatus().then(setStatus);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refreshConversations();
    refreshStatus();
  }, [enabled, refreshConversations, refreshStatus]);

  // Esc closes the recent-chats rail (parity with the old dock).
  useEffect(() => {
    if (!historyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHistoryOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [historyOpen]);

  // The panel calls this whenever the active conversation changes — refresh the
  // history list + usage tiles and track which row to highlight.
  const handleConversationsChanged = useCallback(
    (id: string | undefined) => {
      setCurrentId(id);
      void refreshConversations();
      refreshStatus();
    },
    [refreshConversations, refreshStatus],
  );

  const openFromHistory = useCallback((id: string) => {
    panelRef.current?.openConversation(id);
    setHistoryOpen(false);
  }, []);

  // Navbar actions: start a new chat + toggle the recent-chats rail. The toggle
  // is a square icon button (outline when closed, filled while the rail is open).
  const actions = useMemo(
    () =>
      enabled ? (
        <>
          <Button
            variant="default"
            size="sm"
            onClick={() => panelRef.current?.startNewChat()}
          >
            <Plus className="h-4 w-4" />
            {t("New chat")}
          </Button>
          <Button
            variant={historyOpen ? "secondary" : "outline"}
            size="icon-sm"
            // The navbar action wrapper forces every button to h-10; pin the
            // width to match on lg (icon-sm shrinks to w-8 there) so the toggle
            // stays a true square on desktop.
            className="w-10 lg:w-10"
            aria-label={t("Recent chats")}
            title={t("Recent chats")}
            aria-pressed={historyOpen}
            onClick={() => setHistoryOpen((open) => !open)}
          >
            <History className="h-4 w-4" />
          </Button>
        </>
      ) : null,
    [enabled, historyOpen],
  );
  useSetPageActions(actions);

  if (!enabled) {
    return (
      <PageTransition>
        <EmptyState
          icon={<Robot className="h-8 w-8" />}
          title="B.R.O."
          description={t("B.R.O. is not available.")}
        />
      </PageTransition>
    );
  }

  const credits = status?.credits;
  const pendingReview = conversations.filter((c) => c.awaitingConfirm).length;
  // The conversation currently loaded in the panel (if any) — its name mirrors
  // the history sidebar's title, shown as a header above the chat.
  const activeConversation = currentId
    ? conversations.find((c) => c.id === currentId)
    : undefined;
  const metrics = (
    <div className="korvin-metric-grid">
      <MetricTile
        title={t("Conversations")}
        value={conversations.length}
        icon={ChatCircle}
      />
      <MetricTile
        title={t("Awaiting your review")}
        value={pendingReview}
        icon={Bell}
      />
      <MetricTile
        title={t("Credits used")}
        value={credits ? credits.used.toLocaleString() : "—"}
        icon={Gauge}
      />
      <MetricTile
        title={t("Credits remaining")}
        value={
          credits?.remaining != null
            ? credits.remaining.toLocaleString()
            : "—"
        }
        icon={Sparkles}
      />
    </div>
  );

  return (
    <ServicePageShell
      backgroundClassName={NEUTRAL_PAGE_ACCENT}
      kicker={t("Assistant")}
      title="B.R.O."
      description={t("Business Records Orchestrator")}
      metrics={metrics}
    >
      {status?.paused ? (
        <div className="mb-4 flex flex-col gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-medium text-destructive">{t("B.R.O. credits exhausted")}</p>
            <p className="mt-1 text-muted-foreground">
              {t("Top up or upgrade your plan to continue using B.R.O.")}
            </p>
          </div>
          <Button asChild>
            <Link to="/settings/billing">{t("Open billing")}</Link>
          </Button>
        </div>
      ) : null}

      {activeConversation ? (
        <SectionHeader
          className="mb-4 [&_h2]:line-clamp-1"
          title={activeConversation.title || t("Untitled chat")}
          description={relTime(activeConversation.updatedAt)}
        />
      ) : null}

      <BroChatPanel
        ref={panelRef}
        onConversationsChanged={handleConversationsChanged}
      />

      {/* Recent-chats rail — a full-height panel on the right edge of the
          screen (like the previous B.R.O. dock), portaled to the body so it
          sits above the app chrome instead of inside the page. */}
      {historyOpen
        ? createPortal(
            <>
              <div
                className="fixed inset-0 z-[80] bg-black/40 backdrop-blur-sm"
                onClick={() => setHistoryOpen(false)}
                aria-hidden
              />
              <aside
                aria-label={t("Recent chats")}
                className="fixed inset-y-0 right-0 z-[81] flex w-[min(100vw-1rem,26rem)] flex-col border-l border-border bg-card shadow-xl sm:w-[26rem]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                  <p className="text-sm font-semibold">{t("Recent chats")}</p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    aria-label={t("Close")}
                    onClick={() => setHistoryOpen(false)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
                  <BroHistoryList
                    conversations={conversations}
                    loading={historyLoading}
                    currentId={currentId}
                    onSelect={openFromHistory}
                  />
                </div>
              </aside>
            </>,
            document.body,
          )
        : null}
    </ServicePageShell>
  );
}
