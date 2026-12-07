// Settings > Agents, in the desktop app (spec stories 125, 126, 129, 133, #81):
// the local connector, off by default and kept on this computer, and the agent
// grants, kept in the business file. Each grant has its own switches for what
// its agent may do. A grant's token is shown once, in the dialog that creates
// it, and never again.
import { useEffect, useId, useState, type ReactNode } from "react";

import agentSkill from "../../../skills/kleaf/SKILL.md?raw";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { AGENT_ICON_KEYS, AgentIcon, agentIcon, agentIconFromName, agentIconName, type AgentIconKey } from "@/components/agents/agent-icons";
import { clientForAgent, clientIcon, clientName, clientSnippet, clientSteps, MCP_CLIENTS, type McpClient } from "@/components/agents/client-setup";
import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel, FieldSection } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Check, ChevronDown, Copy, Download, Link2, PauseCircle, Plus, Robot, Trash2, X } from "@/components/ui/phosphor-icons";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsEmptyState, SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import {
  AGENT_AREAS,
  createAgentGrant,
  revokeAgentGrant,
  updateAgentGrant,
  type AgentArea,
  type AgentGrant,
  type AgentGrantSwitches,
} from "@/lib/agent-grants-storage";
import { agentSetupPrompt } from "@/lib/agent-setup-prompt";
import { downloadBlob } from "@/lib/csv-export";
import { desktopErrorText, type KleafDesktop, type LocalConnectorState } from "@/lib/desktop";
import { formatDate, formatTimeAgo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { api as rpc } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

const errorText = (error: unknown) => (error instanceof Error && error.message ? error.message : t("Something went wrong. Please try again."));

export function AgentAccessSettingsCard({ api }: { api: KleafDesktop }) {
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
      toast({ title: t("Agent grant revoked"), description: t("{{name}} can no longer use this business file.").replace("{{name}}", grant.agentName) });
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
        "An AI agent you run yourself can work with this business file through the local connector, with a grant you create here. Each grant has its own switches for what its agent may do. Nothing leaves this computer through kleaf.",
      )}
      actions={
        <Button variant="ghost" onClick={() => { setSetup(false); setCreating(true); }}>
          <SettingsButtonContent icon={<Plus className="h-4 w-4" />} label={t("Create agent grant")} showLabelOnMobile />
        </Button>
      }
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Local connector")}
          description={t(
            "Off by default. When on, agents with a grant connect on this computer, from this user account only, while the business file is unlocked.",
          )}
        >
          <Switch
            aria-label={t("Local connector")}
            checked={connector?.on ?? false}
            disabled={!connector || saving}
            onCheckedChange={(on) => void turn(on)}
          />
        </SettingsRow>
        <SettingsRow title={t("MCP server setup")} description={t("Connect an agent using a private stdio configuration.")}>
          <Button variant="outline" size="settings-action" disabled={!connector?.bridgePath || saving}
            onClick={() => { setSetup(true); setCreating(true); }}>
            <SettingsButtonContent icon={<Link2 className="h-4 w-4" />} label={t("Set up MCP")} showLabelOnMobile />
          </Button>
        </SettingsRow>
      </SettingsPanel>
      {grants?.length === 0 ? <SettingsEmptyState icon={Robot}>{t("No agent has a grant.")}</SettingsEmptyState> : null}
      {(grants ?? []).map((grant) => (
        <AgentGrantPanel key={grant.id} grant={grant} onRevoke={() => setRevoking(grant)} />
      ))}

      <DeleteConfirmDialog
        open={Boolean(revoking)}
        title={t("Revoke agent grant?")}
        description={t("The agent can no longer use this business file. To let it back in, create a new grant.")}
        itemName={revoking?.agentName}
        holdLabel={t("Hold to revoke")}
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

/** Each area's name and what it holds, as the person reads them. */
const areaText = (area: AgentArea): [string, string] =>
  ({
    sales: [t("Sales and customers"), t("Customers, leads, quotes, sales and invoices. Invoices can be read, never issued.")],
    stock: [t("Catalog and stock"), t("Products, services, stock levels and stock movements.")],
    purchasing: [t("Suppliers and purchasing"), t("Suppliers, purchase orders and expenses.")],
    schedule: [t("Calendar and appointments"), t("Calendar events and service appointments.")],
    workshop: [t("Vehicles and workshop"), t("Vehicles, repair orders, rentals and vehicles for sale.")],
    stays: [t("Bookings"), t("Accommodation bookings and their guests.")],
    business: [t("Business"), t("Locations, staff, shifts, reports and History. Settings can be read, never changed.")],
  })[area] as [string, string];

/** A row's title that opens and folds what follows it; its ::after makes the whole row (`relative`) the target. */
function DisclosureTitle({
  open,
  onToggle,
  controls,
  label,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  controls: string;
  label?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className="inline-flex items-center gap-2 text-left after:absolute after:inset-0 after:content-['']"
    >
      <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-fast ease-kleaf", !open && "-rotate-90")} />
      {children}
    </button>
  );
}

/** One agent's grant: every switch saves at once, and the agent's next call follows it. */
function AgentGrantPanel({ grant, onRevoke }: { grant: AgentGrant; onRevoke: () => void }) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  // Folded on every visit: the header names the agent and says whether it is on.
  const [open, setOpen] = useState(false);
  // The areas are set once, if ever: they stay folded away under Advanced.
  const [advanced, setAdvanced] = useState(false);
  const bodyId = useId();
  const areasId = useId();
  const named = (text: string) => text.replace("{{name}}", grant.agentName);

  const save = async (switches: Partial<AgentGrantSwitches>) => {
    setSaving(true);
    try {
      await updateAgentGrant(grant.id, switches);
    } catch (error) {
      toast({ title: t("Couldn't save changes"), description: errorText(error), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };
  const toggle = (label: string, checked: boolean, switches: (on: boolean) => Partial<AgentGrantSwitches>, className?: string) => (
    <Switch aria-label={named(label)} checked={checked} disabled={saving} onCheckedChange={(on) => void save(switches(on))} className={className} />
  );

  return (
    <SettingsPanel role="group" aria-label={grant.agentName} className="mt-4">
      <SettingsRow
        className={cn("relative bg-secondary/50", !open && "border-b-0")}
        title={
          <DisclosureTitle open={open} onToggle={() => setOpen((shown) => !shown)} controls={bodyId}>
            <AgentIcon icon={agentIcon(grant.icon, grant.agentName)} />
            <span>{grant.agentName}</span>
            {grant.enabled ? null : (
              <Badge variant="secondary" icon={PauseCircle}>
                {t("Paused")}
              </Badge>
            )}
          </DisclosureTitle>
        }
        description={[
          t("Created {{date}}").replace("{{date}}", formatDate(grant.createdAt)),
          grant.lastUsedAt ? t("Last used {{when}}").replace("{{when}}", formatTimeAgo(grant.lastUsedAt)) : null,
          grant.clientLabel ? t("Last connected from {{client}}").replace("{{client}}", grant.clientLabel) : null,
          grant.changesTotal
            ? t("Changes: {{count}}, today {{today}}").replace("{{count}}", String(grant.changesTotal)).replace("{{today}}", String(grant.changesToday))
            : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        {toggle(t("{{name}} is on"), grant.enabled, (enabled) => ({ enabled }))}
      </SettingsRow>

      <CollapsibleRegion open={open}>
        <div id={bodyId}>
          <SettingsRow title={t("Read records")} description={t("Search and list records in the areas switched on below.")}>
            {toggle(t("{{name}} may read records"), grant.canRead, (canRead) => ({ canRead }))}
          </SettingsRow>
          <SettingsRow
            title={t("Add and change records")}
            description={t("A change applies at once. History shows it under this agent's name, and you can reverse it there. An agent can never delete a record.")}
          >
            {toggle(t("{{name}} may add and change records"), grant.canChange, (canChange) => ({ canChange }))}
          </SettingsRow>
          <SettingsRow
            title={t("See prices")}
            description={t(
              "Selling prices, costs and money totals. When off, those fields are left out and the agent cannot set them. Some records, such as orders, quotes and stock items, can then be added but not edited.",
            )}
          >
            {toggle(t("{{name}} may see prices"), grant.canSeePrices, (canSeePrices) => ({ canSeePrices }))}
          </SettingsRow>

          <SettingsRow
            className="relative"
            title={
              <DisclosureTitle
                open={advanced}
                onToggle={() => setAdvanced((shown) => !shown)}
                controls={areasId}
                label={named(t("Advanced settings for {{name}}"))}
              >
                {t("Advanced")}
              </DisclosureTitle>
            }
            description={t("The parts of the business this agent reaches: {{count}} of {{total}} are on.")
              .replace("{{count}}", String(grant.areas.length))
              .replace("{{total}}", String(AGENT_AREAS.length))}
          />
          <CollapsibleRegion open={advanced}>
            <div id={areasId} className="border-b border-border">
              {AGENT_AREAS.map((area) => {
                const [title, description] = areaText(area);
                return (
                  <SettingsRow key={area} title={title} description={description} className="relative border-b-0 bg-fill-sunken/60 pl-9">
                    {/* Static, so the switch's own hit area (::before) spans the row. */}
                    {toggle(
                      `{{name}}: ${title}`,
                      grant.areas.includes(area),
                      (on) => ({ areas: AGENT_AREAS.filter((other) => (other === area ? on : grant.areas.includes(other))) }),
                      "static before:inset-0",
                    )}
                  </SettingsRow>
                );
              })}
            </div>
          </CollapsibleRegion>

          <SettingsRow title={t("Revoke this grant")} description={t("The agent's token stops working at once.")}>
            <Button
              variant="outline"
              size="settings-action"
              className="kleaf-dialog-danger-action"
              aria-label={t("Revoke {{name}}").replace("{{name}}", grant.agentName)}
              onClick={onRevoke}
            >
              <SettingsButtonContent icon={<Trash2 className="h-4 w-4" />} label={t("Revoke")} showLabelOnMobile />
            </Button>
          </SettingsRow>
        </div>
      </CollapsibleRegion>
    </SettingsPanel>
  );
}

function CreateGrantDialog({ api, setup, onEnabled, onClose }: { api: KleafDesktop; setup?: LocalConnectorState; onEnabled: () => void; onClose: () => void }) {
  const { toast } = useToast();
  const [agentName, setAgentName] = useState("");
  // The logo follows the name until the person picks one.
  const [pickedIcon, setPickedIcon] = useState<AgentIconKey | null>(null);
  const icon = pickedIcon ?? agentIconFromName(agentName);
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
      setToken((await createAgentGrant(agentName.trim(), icon)).token);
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
    return (
      <FormDialogShell
        title={setup ? t("Connect {{name}}").replace("{{name}}", agentName.trim()) : t("The agent's token")}
        description={
          setup
            ? t("The token is shown only now: connect the agent before you close this.")
            : t("Give the agent this token as KLEAF_GRANT in its MCP settings. It is shown only now.")
        }
        contentClassName={setup ? "sm:max-w-3xl" : "sm:max-w-2xl"}
      >
        <div>
          <FieldSection title={t("Token")}>
            <div className="flex items-stretch gap-2">
              <p aria-label={t("Token")} className="kleaf-secret-text min-w-0 flex-1 text-sm">
                {token}
              </p>
              <Button variant="outline" size="icon" className="h-auto w-10 shrink-0" aria-label={t("Copy token")} tooltip={t("Copy token")} onClick={() => void copy(token)}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </FieldSection>
          {setup?.bridgePath ? (
            <ConnectSections
              token={token}
              command={setup.bridgePath}
              connectorDir={setup.connectorDir}
              platform={api.windowChrome?.platform}
              suggested={clientForAgent(icon, agentName)}
              copy={copy}
            />
          ) : null}
        </div>
        <FormDialogFooter>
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
            "The agent decides what it does with the data it reads, including sending it to an online AI service. Create a grant only for an agent you trust with the parts of this business file you switch on for it.",
          )}
        </p>
        <p className="text-sm">{t("A new grant can read the catalog and stock, without prices. You switch on more after creating it.")}</p>
        {setup && !setup.on && <p className="text-sm">{t("Creating this grant also turns on the local connector.")}</p>}
        <Field>
          <FieldLabel htmlFor="agent-name">{t("Agent name")}</FieldLabel>
          <div className="flex gap-2">
            <Select value={icon} onValueChange={(value) => setPickedIcon(value as AgentIconKey)}>
              {/* A square that shows only the logo: the list names them. */}
              <SelectTrigger aria-label={t("Agent icon")} className="w-[var(--control-h)] shrink-0 justify-center px-0 [&>span]:flex [&>svg]:hidden">
                <SelectValue>
                  <AgentIcon icon={icon} />
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {AGENT_ICON_KEYS.map((key) => (
                  <SelectItem key={key} value={key}>
                    <span className="flex items-center gap-2">
                      <AgentIcon icon={key} />
                      {agentIconName(key)}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input id="agent-name" autoComplete="off" maxLength={100} value={agentName} onChange={(event) => setAgentName(event.target.value)} />
          </div>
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

/**
 * How to connect the agent, two ways: the steps and the settings entry for the person's MCP client,
 * or the setup prompt, one text the agent takes in its chat with the entry, the token and the skill.
 * The skill alone has its own section below.
 */
function ConnectSections({
  token,
  command,
  connectorDir,
  platform,
  suggested,
  copy,
}: {
  token: string;
  command: string;
  connectorDir?: string;
  platform?: string;
  suggested: McpClient;
  copy: (value: string) => Promise<void>;
}) {
  const [method, setMethod] = useState<"config" | "prompt">("config");
  const [client, setClient] = useState(suggested);
  const env = { KLEAF_GRANT: token, ...(connectorDir ? { KLEAF_CONNECTOR_DIR: connectorDir } : {}) };
  const entry = { command, env };
  const snippet = clientSnippet(client, entry);
  const prompt = agentSetupPrompt({ config: clientSnippet("other", entry), skill: agentSkill });
  const methods = [
    { value: "config" as const, label: t("MCP configuration"), content: t("MCP configuration") },
    { value: "prompt" as const, label: t("Setup prompt"), content: t("Setup prompt") },
  ];

  return (
    <>
      <FieldSection title={t("Connect the agent")}>
        <SegmentedControl<"config" | "prompt"> value={method} onValueChange={setMethod} ariaLabel={t("How to connect the agent")} items={methods} className="w-full" itemClassName="flex-1" />
        {method === "config" ? (
          <>
            <Field>
              <FieldLabel>{t("MCP client")}</FieldLabel>
              <Select value={client} onValueChange={(value) => setClient(value as McpClient)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MCP_CLIENTS.map((option) => (
                    <SelectItem key={option} value={option}>
                      <span className="flex items-center gap-2">
                        <AgentIcon icon={clientIcon(option)} />
                        {clientName(option)}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
              {clientSteps(client, platform).map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md border border-border bg-fill-sunken p-3 font-mono text-xs">
              {snippet}
            </pre>
            <div className="space-y-3">
              <Button variant="outline" onClick={() => void copy(snippet)}>
                <Copy className="h-4 w-4" />
                {t("Copy MCP configuration")}
              </Button>
              <p className="text-sm text-muted-foreground">{t("Then ask the agent to search the catalog, to test the connection.")}</p>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {t(
                "One text with everything the agent needs: the server, its token, how to connect and test it, and the agent skill. Paste it into a chat with the agent, or attach the file, and the agent sets itself up.",
              )}
            </p>
            <Alert variant="warning" role="note">
              {t("The token and the MCP setup then stay in that chat for as long as it is kept. Use this only with an agent whose chats stay private to you.")}
            </Alert>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => void copy(prompt)}>
                <Copy className="h-4 w-4" />
                {t("Copy setup prompt")}
              </Button>
              <Button
                variant="outline"
                onClick={() => downloadBlob("kleaf-setup-prompt.md", new Blob([prompt], { type: "text/markdown;charset=utf-8" }))}
              >
                <Download className="h-4 w-4" />
                {t("Save as file")}
              </Button>
            </div>
          </>
        )}
      </FieldSection>
      <FieldSection title={t("Agent skill")}>
        <p className="text-sm text-muted-foreground">
          {t("Optional, and already in the setup prompt: how the agent should work with kleaf. Save the copied text as kleaf/SKILL.md in the agent’s skills folder.")}
        </p>
        <div>
          <Button variant="outline" onClick={() => void copy(agentSkill)}>
            <Copy className="h-4 w-4" />
            {t("Copy agent skill")}
          </Button>
        </div>
      </FieldSection>
    </>
  );
}
