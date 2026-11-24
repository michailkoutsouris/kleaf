import { ChatCircle, Loader2 } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { BroConversationSummary } from "@/lib/bro-client";

// Compact relative time ("just now", "5m", "3h", "2d", else date).
export function relTime(ts: number): string {
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return t("just now");
  if (min < 60) return `${min}${t("m")}`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}${t("h")}`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}${t("d")}`;
  return new Date(ts).toLocaleDateString();
}

interface BroHistoryListProps {
  conversations: BroConversationSummary[];
  loading: boolean;
  currentId?: string;
  onSelect: (id: string) => void;
}

export function BroHistoryList({
  conversations,
  loading,
  currentId,
  onSelect,
}: BroHistoryListProps) {
  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("Loading...")}
      </div>
    );
  }
  if (conversations.length === 0) {
    return (
      <div className="space-y-2 py-10 text-center">
        <ChatCircle className="mx-auto h-8 w-8 text-muted-foreground/60" />
        <p className="text-sm text-muted-foreground">{t("No conversations yet")}</p>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      {conversations.map((conv) => (
        <button
          key={conv.id}
          type="button"
          onClick={() => onSelect(conv.id)}
          className={cn(
            "flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left transition-colors",
            conv.id === currentId
              ? "border-primary/40 bg-primary/5"
              : "border-border hover:border-border-strong/70 hover:bg-muted/50",
          )}
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-foreground">
              {conv.title || t("Untitled chat")}
            </p>
            <p className="text-xs text-muted-foreground">{relTime(conv.updatedAt)}</p>
          </div>
          {conv.inProgress ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[0.68rem] font-medium text-amber-700 dark:text-amber-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
              {conv.awaitingConfirm ? t("Awaiting you") : t("In progress")}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
