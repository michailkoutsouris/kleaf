// The top bar's agent label, right of the search: whether the local connector listens, and which
// agent last used kleaf and how long ago, kept up to date while it shows. An agent's client may
// attach only for each call, so the label follows the time of the last call (saved to the business
// file, service/src/local/service.ts) rather than the attachment. It opens Settings > Agents. Absent
// until agents are set up on this computer. It also turns what agents change into toasts.
import { desktopOnly, type DesktopProps } from "@/components/desktop/desktop-only";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { ColorDot } from "@/components/ui/color-dot";
import { TONE_TEXT, type Tone } from "@/components/ui/tone";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { agentActivityText } from "@/lib/activity-labels";
import type { AgentGrant } from "@/lib/agent-grants-storage";
import type { KleafDesktop } from "@/shared/desktop-contract";
import { formatTimeAgo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { cn } from "@/lib/utils";

export const AGENTS_SETTINGS_PATH = "/settings/organization?tab=settings-agents";

/** How long the light stays green after an agent's call, and how long it pulses. */
const ACTIVE_MS = 60_000;
const WORKING_MS = 10_000;

/** The time now, ticking each second for a minute after `since`, then every 30 seconds. */
function useNow(since: number | null) {
  const [now, setNow] = useState(Date.now);
  const recent = since !== null && now - since < ACTIVE_MS;
  useEffect(() => {
    if (since === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), recent ? 1000 : 30_000);
    return () => window.clearInterval(timer);
  }, [since, recent]);
  return now;
}

/** Each change an agent makes, as a toast that the notification history keeps once, whichever window shows it. */
function useAgentActivityToasts(bridge: KleafDesktop) {
  useEffect(
    () =>
      bridge.onAgentActivity?.((activity) => {
        const { title, body } = agentActivityText(activity, t);
        toast({
          title,
          description: body,
          variant: "info",
          actions: [toastLinks.history()],
          history: { source: "toast", dedupeKey: `agent:${activity.changes[0]?.id}` },
        });
      }),
    [bridge],
  );
}

export const AgentConnectionIndicator = desktopOnly(function AgentConnectionIndicator({ api: bridge }: DesktopProps) {
  const navigate = useNavigate();
  const { data: grants, dataUpdatedAt } = useRpcQuery<AgentGrant[]>(api.agentGrants.listGrants, {});
  const [on, setOn] = useState(false);
  useAgentActivityToasts(bridge);

  // The connector's switch announces itself as a change to the grants list (desktop/main.ts), so this follows it.
  useEffect(() => {
    let current = true;
    void bridge.localConnector().then((state) => current && setOn(state.on));
    return () => {
      current = false;
    };
  }, [bridge, dataUpdatedAt]);

  const latest = (grants ?? []).reduce<AgentGrant | undefined>(
    (last, grant) => (grant.lastUsedAt != null && (last?.lastUsedAt == null || grant.lastUsedAt > last.lastUsedAt) ? grant : last),
    undefined,
  );
  const lastUsedAt = latest?.lastUsedAt ?? null;
  const now = useNow(lastUsedAt);

  if (!on && !grants?.length) return null;

  const connected = on ? (grants ?? []).filter((grant) => grant.connected && grant.enabled) : [];
  const age = lastUsedAt === null ? Infinity : now - lastUsedAt;
  const state = !on ? "off" : age < WORKING_MS ? "working" : connected.length || age < ACTIVE_MS ? "connected" : "idle";
  const names = connected.map((grant) => grant.agentName).join(", ");
  // The label is the button's name: the agent last used and how long ago, or the attached agents, or the connector's state.
  const named = latest?.agentName ?? (names || null);
  const label = !on ? t("MCP off") : named ? t("MCP: {{names}}").replace("{{names}}", named) : t("MCP ready");
  const when = on && lastUsedAt !== null ? formatTimeAgo(lastUsedAt, now, "short") : null;
  const status = [
    !on ? t("The local connector is off") : connected.length ? t("Connected: {{names}}").replace("{{names}}", names) : t("No agent is connected"),
    latest && lastUsedAt !== null
      ? t("Last used by {{name}} {{when}}").replace("{{name}}", latest.agentName).replace("{{when}}", formatTimeAgo(lastUsedAt, now))
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Button
      variant="ghost"
      data-agent-indicator
      data-state={state}
      className={cn("min-w-0 max-w-[20rem] shrink gap-2 px-2.5", TONE_TEXT[STATE_TONE[state]])}
      tooltip={status}
      onClick={() => navigate(AGENTS_SETTINGS_PATH)}
    >
      {/* The status light: grey off, amber listening, green for a minute after an agent's call, pulsing while calls come. */}
      <ColorDot tone={STATE_TONE[state]} className={cn(state === "working" && "motion-safe:animate-pulse")} />
      <span className="truncate">{label}</span>
      {when ? <span className="shrink-0 tabular-nums text-muted-foreground">· {when}</span> : null}
    </Button>
  );
});

const STATE_TONE = { off: "neutral", idle: "warning", connected: "success", working: "success" } as const satisfies Record<string, Tone>;
