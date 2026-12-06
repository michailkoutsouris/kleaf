// The top bar's agent indicator: whether the local connector listens, and which agents' clients are
// attached to the app this moment (the service counts the bridges, worker/src/local/service.ts).
// It opens Settings > Agents. Absent until agents are set up on this computer.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Robot } from "@/components/ui/phosphor-icons";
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
  const status = !on
    ? t("The local connector is off")
    : connected.length
      ? t("Connected: {{names}}").replace("{{names}}", connected.map((grant) => grant.agentName).join(", "))
      : t("No agent is connected");
  const label = `${t("Agents")}. ${status}`;

  return (
    <Button
      variant="quiet"
      size="icon"
      data-agent-indicator
      data-state={state}
      className={cn("relative shrink-0", state === "off" && "text-muted-foreground/60")}
      aria-label={label}
      tooltip={label}
      onClick={() => navigate(AGENTS_SETTINGS_PATH)}
    >
      <Robot aria-hidden="true" className="size-4 shrink-0" />
      {/* The state is in the button's name; the dot repeats it for the eye. */}
      {state === "off" ? null : (
        <span
          aria-hidden="true"
          className={cn(
            "absolute right-1 top-1 size-2 rounded-full border border-background",
            state === "connected" ? "bg-success" : "bg-muted-foreground/50",
          )}
        />
      )}
    </Button>
  );
}
