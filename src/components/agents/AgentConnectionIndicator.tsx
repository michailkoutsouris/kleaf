// The top bar's agent label, right of the search: whether the local connector listens, and which
// agents' clients are attached to the app this moment (the service counts the bridges, worker/src/local/service.ts).
// It opens Settings > Agents. Absent until agents are set up on this computer.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import type { AgentGrant } from "@/lib/agent-grants-storage";
import type { KorvinDesktop } from "@/lib/desktop";
import { t } from "@/lib/i18n";
import { api as rpc } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { cn } from "@/lib/utils";

export const AGENTS_SETTINGS_PATH = "/settings/organization?tab=settings-agents";

export function AgentConnectionIndicator({ api }: { api: KorvinDesktop }) {
  const navigate = useNavigate();
  const { data: grants, dataUpdatedAt } = useRpcQuery<AgentGrant[]>(rpc.agentGrants.listGrants, {});
  const [on, setOn] = useState(false);

  // The connector's switch announces itself as a change to the grants list (desktop/main.ts), so this follows it.
  useEffect(() => {
    let current = true;
    void api.localConnector().then((state) => current && setOn(state.on));
    return () => {
      current = false;
    };
  }, [api, dataUpdatedAt]);

  if (!on && !grants?.length) return null;

  const connected = on ? (grants ?? []).filter((grant) => grant.connected && grant.enabled) : [];
  const state = !on ? "off" : connected.length ? "connected" : "idle";
  const names = connected.map((grant) => grant.agentName).join(", ");
  // The label is the button's name; the tooltip says the same in a sentence.
  const label = !on ? t("MCP off") : connected.length ? t("MCP: {{names}}").replace("{{names}}", names) : t("MCP ready");
  const status = !on
    ? t("The local connector is off")
    : connected.length
      ? t("Connected: {{names}}").replace("{{names}}", names)
      : t("No agent is connected");

  return (
    <Button
      variant="ghost"
      size="sm"
      data-agent-indicator
      data-state={state}
      className={cn("min-w-0 max-w-[16rem] shrink gap-2", TONE[state].text)}
      tooltip={status}
      onClick={() => navigate(AGENTS_SETTINGS_PATH)}
    >
      {/* The status light: grey off, amber listening, green with an agent attached. */}
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", TONE[state].light)} />
      <span className="truncate">{label}</span>
    </Button>
  );
}

const TONE = {
  off: { text: "text-muted-foreground", light: "bg-muted-foreground/40" },
  idle: { text: "text-warning", light: "bg-warning-solid" },
  connected: { text: "text-success", light: "bg-success-solid" },
} as const;
