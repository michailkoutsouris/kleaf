// Settings > Agent access, in the desktop app (spec stories 125, 126, 129, 133):
// the local connector, off by default and kept on this computer, and the agent
// grants, kept in the business file. A grant's token is shown once, in the
// dialog that creates it, and never again.
import { useEffect, useState } from "react";

import agentSkill from "../../../skills/lm-korvin/SKILL.md?raw";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Check, Copy, Plus, Robot, Trash2, X } from "@/components/ui/phosphor-icons";
import { SettingsEmptyState, SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { createAgentGrant, revokeAgentGrant, type AgentGrant } from "@/lib/agent-grants-storage";
import { desktopErrorText, type KorvinDesktop, type LocalConnectorState } from "@/lib/desktop";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api as rpc } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

const errorText = (error: unknown) => (error instanceof Error && error.message ? error.message : t("Something went wrong. Please try again."));

export function AgentAccessSettingsCard({ api }: { api: KorvinDesktop }) {
  const { toast } = useToast();
  const [connector, setConnector] = useState<LocalConnectorState>();
  const [saving, setSaving] = useState(false);
  const [setup, setSetup] = useState(false);
  const [creating, setCreating] = useState(false);
  // Revoking cuts an agent off at once: it is confirmed first.
  const [revoking, setRevoking] = useState<AgentGrant | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const { data: grants } = useRpcQuery<AgentGrant[]>(rpc.agentGrants.listGrants, {});

  useEffect(() => {
    void api.localConnector().then(setConnector);
  }, [api]);

  const turn = async (on: boolean) => {
    setSaving(true);
    try {
      const reply = await api.setLocalConnector(on);
      if (reply.status === 200) {
        setConnector((current) => current && { ...current, on });
        toast({ title: on ? t("Local connector turned on") : t("Local connector turned off") });
      } else toast({ title: t("Couldn't save changes"), description: desktopErrorText(reply.body), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const revoke = async (grant: AgentGrant) => {
    setRevokeBusy(true);
    try {
      await revokeAgentGrant(grant.id);
      toast({ title: t("Agent grant revoked"), description: t("{{name}} can no longer read this business file.").replace("{{name}}", grant.agentName) });
      setRevoking(null);
    } catch (error) {
      toast({ title: t("Couldn't revoke the agent grant"), description: errorText(error), variant: "destructive" });
    } finally {
      setRevokeBusy(false);
    }
  };

  return (
    <SettingsSection
      aria-label={t("Agent access")}
      title={t("Agent access")}
      description={t(
        "An AI agent you run yourself can search this business file's catalog and read its stock levels through the local connector, with a grant you create here. Prices are never shared, and nothing leaves this computer through LM Korvin.",
      )}
      actions={
        <Button variant="outline" size="settings-action" onClick={() => { setSetup(false); setCreating(true); }}>
          <SettingsButtonContent icon={<Plus className="h-4 w-4" />} label={t("Create agent grant")} showLabelOnMobile />
        </Button>
      }
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Local connector")}
          description={
            connector?.supported === false
              ? t("The local connector is not available on Windows yet.")
              : t(
                  "Off by default. When on, agents with a grant connect on this computer, from this user account only, while the business file is unlocked.",
                )
          }
        >
          <Switch
            aria-label={t("Local connector")}
            checked={connector?.on ?? false}
            disabled={!connector?.supported || saving}
            onCheckedChange={(on) => void turn(on)}
          />
        </SettingsRow>
        <SettingsRow title={t("MCP server setup")} description={t("Connect an agent using a private stdio configuration.")}>
          <Button variant="outline" size="settings-inline" disabled={!connector?.supported || !connector.bridgePath || saving}
            onClick={() => { setSetup(true); setCreating(true); }}>{t("Set up MCP")}</Button>
        </SettingsRow>
        {(grants ?? []).map((grant) => (
          <SettingsRow
            key={grant.id}
            title={grant.agentName}
            description={[
              t("Created {{date}}").replace("{{date}}", formatDate(grant.createdAt)),
              grant.clientLabel ? t("Last connected from {{client}}").replace("{{client}}", grant.clientLabel) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          >
            <Button
              variant="outline"
              size="settings-action"
              className="korvin-dialog-danger-action"
              aria-label={t("Revoke {{name}}").replace("{{name}}", grant.agentName)}
              onClick={() => setRevoking(grant)}
            >
              <SettingsButtonContent icon={<Trash2 className="h-4 w-4" />} label={t("Revoke")} showLabelOnMobile />
            </Button>
          </SettingsRow>
        ))}
      </SettingsPanel>
      {grants?.length === 0 ? <SettingsEmptyState icon={Robot}>{t("No agent has a grant.")}</SettingsEmptyState> : null}

      <DeleteConfirmDialog
        open={Boolean(revoking)}
        title={t("Revoke agent grant?")}
        description={t("The agent can no longer read this business file. To let it back in, create a new grant.")}
        itemName={revoking?.agentName}
        confirmButtonText={t("Revoke")}
        isLoading={revokeBusy}
        onCancel={() => setRevoking(null)}
        onConfirm={() => revoking && void revoke(revoking)}
      />

      {/* Mounted only while open, so the token leaves the screen with the dialog. */}
      <Dialog open={creating} onOpenChange={(open) => !open && setCreating(false)}>
        {creating ? <CreateGrantDialog api={api} setup={setup ? connector : undefined} onEnabled={() => setConnector(current => current && { ...current, on: true })} onClose={() => setCreating(false)} /> : null}
      </Dialog>
    </SettingsSection>
  );
}

function CreateGrantDialog({ api, setup, onEnabled, onClose }: { api: KorvinDesktop; setup?: LocalConnectorState; onEnabled: () => void; onClose: () => void }) {
  const { toast } = useToast();
  const [agentName, setAgentName] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      if (setup && !setup.on) {
        const reply = await api.setLocalConnector(true);
        if (reply.status !== 200) throw new Error(desktopErrorText(reply.body));
        onEnabled();
      }
      setToken((await createAgentGrant(agentName.trim())).token);
    } catch (error) {
      toast({ title: t("Couldn't create the agent grant"), description: errorText(error), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const copy = async (value: string) => {
    try {
      await api.copyText(value);
      toast({ title: t("Copied") });
    } catch (error) {
      toast({ title: t("Copy failed"), description: errorText(error), variant: "destructive" });
    }
  };

  if (token) {
    const env = { LMK_GRANT: token, ...(setup?.connectorDir ? { LMK_CONNECTOR_DIR: setup.connectorDir } : {}) };
    const config = JSON.stringify({ mcpServers: { "lm-korvin": { command: setup?.bridgePath, args: [], env } } }, null, 2);
    return (
      <FormDialogShell
        title={t("The agent's token")}
        description={t("Give the agent this token as LMK_GRANT in its MCP settings. It is shown only now.")}
        contentClassName="sm:max-w-lg"
      >
        <p aria-label={t("Token")} className="korvin-secret-text text-sm">
          {token}
        </p>
        {setup && <div className="space-y-3">
          <p className="text-sm">{t("Merge the server entry into your MCP client’s private settings and reload the client. For a form-based client, select stdio and enter the command and environment shown below. Keep LM Korvin open and unlocked.")}</p>
          <pre className="overflow-auto whitespace-pre-wrap break-all rounded-md bg-secondary p-3 text-xs">{config}</pre>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void copy(config)}>{t("Copy MCP configuration")}</Button>
            <Button variant="outline" onClick={() => void copy(agentSkill)}>{t("Copy agent skill")}</Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("To install the optional skill, save the copied text as lm-korvin/SKILL.md in your agent’s skills directory. Test the connection by asking the agent to search the catalog.")}</p>
        </div>}
        <FormDialogFooter>
          <Button variant="outline" onClick={() => void copy(token)}>
            <Copy className="h-4 w-4" />
            {t("Copy token")}
          </Button>
          <Button onClick={onClose}>
            <Check className="h-4 w-4" />
            {t("Done")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    );
  }

  return (
    <FormDialogShell title={setup ? t("Set up MCP") : t("Create agent grant")} contentClassName="sm:max-w-md">
      <div className="space-y-4">
        <p className="text-sm font-medium text-destructive">
          {t(
            "The agent decides what it does with the data it reads, including sending it to an online AI service. Create a grant only for an agent you trust with this business file's catalog and stock levels.",
          )}
        </p>
        {setup && !setup.on && <p className="text-sm">{t("Creating this grant also turns on the local connector.")}</p>}
        <Field>
          <FieldLabel htmlFor="agent-name">{t("Agent name")}</FieldLabel>
          <Input id="agent-name" autoComplete="off" maxLength={100} value={agentName} onChange={(event) => setAgentName(event.target.value)} />
        </Field>
        <p className="text-sm text-muted-foreground">
          {t("History shows what the agent does as MCP: {{name}}. The grant lasts until you revoke it.").replace(
            "{{name}}",
            agentName.trim() || t("Agent name"),
          )}
        </p>
      </div>
      <FormDialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          <X className="h-4 w-4" />
          {t("Cancel")}
        </Button>
        <Button onClick={() => void create()} disabled={!agentName.trim()} loading={busy}>
          <Plus className="h-4 w-4" />
          {t("Create grant")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}
