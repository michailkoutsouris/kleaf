import { useCallback, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import {
  Loader2,
  Mail,
  Pencil,
  Save,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from "@/components/ui/phosphor-icons";

import PageTransition from "@/components/PageTransition";
import DataManagement from "@/components/DataManagement";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import {
  SettingsButtonContent,
  SETTINGS_MOBILE_ICON_BUTTON_CLASS,
} from "@/components/settings/SettingsButtonContent";
import { SettingsCashRegisterSection } from "@/components/settings/SettingsSections";
import { MydataSettingsCard } from "@/components/settings/MydataSettingsCard";
import { PaymentSettingsCard } from "@/components/settings/PaymentSettingsCard";
import { ProcurementSettingsCard } from "@/components/settings/ProcurementSettingsCard";
import { useAuth } from "@/context/AuthContext";
import { useOrgRole } from "@/hooks/useOrgRole";
import { useToast } from "@/hooks/use-toast";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  createClientMutationId,
  getRpcScopeContext,
  RpcError,
} from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";
import type { Entitlements } from "@/lib/billing-storage";
import { getLanguage, t } from "@/lib/i18n";
import { authClient } from "@/lib/auth-client";
import { organizationMetadataSchema, validateInput } from "@/lib/validation";
import { DEFAULT_SETTINGS, getSettings, saveSettings } from "@/lib/storage";
// Membership/session changes are emitted by the server-side sync feed.
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  SettingsEmptyState,
  SettingsPanel,
  SettingsRow,
  SettingsSection,
  SettingsStack,
} from "@/components/ui/settings-panel";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
// Tabs removed — flat layout
import { PageHeader } from "@/components/ui/glass";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import {
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { AddressAutocomplete } from "@/components/ui/address-autocomplete";
import {
  addressValueToOrganizationFields,
  buildOrganizationAddressValue,
} from "@/shared/address";
import { formatMoney } from "@/shared/currency";
import { cn } from "@/lib/utils";

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

const ROLE_COLORS: Record<string, string> = {
  owner: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  admin: "bg-blue-500/15 text-blue-700 dark:text-blue-400",
  editor: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  viewer: "bg-slate-500/15 text-slate-700 dark:text-slate-400",
};

const MANAGEABLE_MEMBER_ROLES = ["admin", "editor", "viewer"] as const;

type ManageableMemberRole = (typeof MANAGEABLE_MEMBER_ROLES)[number];

const ROLE_EXAMPLES: Record<
  ManageableMemberRole,
  { summary: string; examples: [string, string] }
> = {
  admin: {
    summary: "Full access to organization management and team access.",
    examples: [
      "Invite members and change roles",
      "Update organization settings and shared configuration",
    ],
  },
  editor: {
    summary: "Can manage daily work without access to team administration.",
    examples: [
      "Create and update operational records",
      "Work with catalog, customers, and sales",
    ],
  },
  viewer: {
    summary: "Read-only access for teammates who only need visibility.",
    examples: [
      "Review data, history, and shared records",
      "Cannot edit records or manage members",
    ],
  },
};

interface Member {
  id: string;
  userId: string;
  role: string;
  user?: { name?: string; email?: string; image?: string | null };
  createdAt?: string;
}

interface PendingInvitation {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt?: string;
  inviter?: {
    user?: {
      name?: string;
      email?: string;
    };
  };
}

interface PendingRoleChange {
  memberId: string;
  memberName: string;
  currentRole: string;
  nextRole: ManageableMemberRole;
}

function isManageableMemberRole(value: string): value is ManageableMemberRole {
  return MANAGEABLE_MEMBER_ROLES.includes(value as ManageableMemberRole);
}

const OrganizationSettings = () => {
  const { organization, refreshProfile } = useAuth();
  const { isOwner, canManage } = useOrgRole();
  const { toast } = useToast();
  const navigate = useNavigate();

  // Plan seat limit (server-enforced by beforeCreateInvitation; this pre-checks
  // the UI). `seats` serializes to null when unlimited (Infinity → null).
  const { data: entitlements } = useRpcQuery<Entitlements>(
    api.billing.getEntitlements,
  );

  // Members tab state
  const [members, setMembers] = useState<Member[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [pendingInvitations, setPendingInvitations] = useState<
    PendingInvitation[]
  >([]);
  const [invitationsLoading, setInvitationsLoading] = useState(false);
  const [cancellingInvitationId, setCancellingInvitationId] = useState<
    string | null
  >(null);
  const [removeMemberId, setRemoveMemberId] = useState<string | null>(null);
  const [removingMember, setRemovingMember] = useState(false);
  const [pendingRoleChange, setPendingRoleChange] =
    useState<PendingRoleChange | null>(null);
  const [roleChangeSubmitting, setRoleChangeSubmitting] = useState(false);

  // Invite dialog
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("editor");
  const [inviting, setInviting] = useState(false);

  // Seats used = members + pending invitations (matches the server count).
  const seatLimit = entitlements?.seats;
  const seatsUsed = members.length + pendingInvitations.length;
  const atSeatLimit =
    typeof seatLimit === "number" &&
    Number.isFinite(seatLimit) &&
    seatsUsed >= seatLimit;

  // General tab: business fields
  const [editMode, setEditMode] = useState(false);
  const [addressSearchInput, setAddressSearchInput] = useState("");
  const [metadata, setMetadata] = useState({
    companyName: "",
    taxId: "",
    gemiNumber: "",
    gemiOffice: "",
    taxOffice: "",
    registryManaged: false,
    registrySource: undefined as "gemi" | undefined,
    businessProfession: "",
    street: "",
    streetNumber: "",
    city: "",
    postalCode: "",
    region: "",
  });
  const [saving, setSaving] = useState(false);

  // Cash register state
  const [baseAmount, setBaseAmount] = useState(
    DEFAULT_SETTINGS.baseRegisterAmount,
  );
  const [organizationCurrency, setOrganizationCurrency] = useState(
    DEFAULT_SETTINGS.currency,
  );
  const [savingBaseAmount, setSavingBaseAmount] = useState(false);
  const addressLanguage = getLanguage() === "el" ? "el" : "en";

  // Load org metadata
  useEffect(() => {
    if (organization) {
      setMetadata({
        companyName: organization.companyName || "",
        taxId: organization.taxId || "",
        gemiNumber: organization.gemiNumber || "",
        gemiOffice: organization.gemiOffice || organization.taxOffice || "",
        taxOffice: organization.taxOffice || "",
        registryManaged: organization.registryManaged === true,
        registrySource:
          organization.registrySource === "gemi" ? "gemi" : undefined,
        businessProfession: organization.businessProfession || "",
        street: organization.street || "",
        streetNumber: organization.streetNumber || "",
        city: organization.city || "",
        postalCode: organization.postalCode || "",
        region: organization.region || "",
      });
      setAddressSearchInput("");
    }
  }, [organization]);

  // Load cash register settings
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await getSettings();
        if (!cancelled && data) {
          setBaseAmount(
            data.baseRegisterAmount ?? DEFAULT_SETTINGS.baseRegisterAmount,
          );
          setOrganizationCurrency(data.currency ?? DEFAULT_SETTINGS.currency);
        }
      } catch {
        // silent
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  // Settings refresh is handled by Convex reactivity

  // Fetch members
  const fetchMembers = useCallback(async () => {
    if (!organization) return;
    setMembersLoading(true);
    try {
      const result = await authClient.organization.listMembers({
        query: { organizationId: organization.id },
      });
      if (result.data) {
        const data = result.data as unknown as {
          members: Member[];
          total: number;
        };
        setMembers(data.members ?? []);
      }
    } catch {
      // silent
    } finally {
      setMembersLoading(false);
    }
  }, [organization]);

  const fetchInvitations = useCallback(async () => {
    if (!organization || !canManage) return;
    setInvitationsLoading(true);
    try {
      const result = await authClient.organization.listInvitations({
        query: { organizationId: organization.id },
      });
      setPendingInvitations(
        ((result.data as unknown as PendingInvitation[]) || []).filter(
          (inv) => inv.status === "pending",
        ),
      );
    } catch {
      setPendingInvitations([]);
    } finally {
      setInvitationsLoading(false);
    }
  }, [canManage, organization]);

  // Load members on mount
  useEffect(() => {
    fetchMembers();
  }, [fetchMembers]);

  useEffect(() => {
    fetchInvitations();
  }, [fetchInvitations]);

  const handleSaveMetadata = async () => {
    const validation = validateInput(organizationMetadataSchema, {
      companyName: metadata.companyName,
      taxId: metadata.taxId || undefined,
      gemiNumber: metadata.gemiNumber || undefined,
      gemiOffice: metadata.gemiOffice || undefined,
      taxOffice: metadata.taxOffice || undefined,
      businessProfession: metadata.businessProfession || undefined,
      street: metadata.street || undefined,
      streetNumber: metadata.streetNumber || undefined,
      city: metadata.city || undefined,
      postalCode: metadata.postalCode || undefined,
      region: metadata.region || undefined,
    });
    if (!validation.success) {
      toast({
        title: t("Couldn't save changes"),
        description:
          validation.error || t("Please review organization details"),
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/organization/update-metadata", {
        method: "PUT",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": createClientMutationId(),
          ...(getRpcScopeContext().organizationId
            ? {
                "X-Korvin-Organization-Id":
                  getRpcScopeContext().organizationId!,
              }
            : {}),
        },
        body: JSON.stringify(validation.data),
      });
      const responseOrganizationId = res.headers.get(
        "X-Korvin-Organization-Id",
      );
      const activeOrganizationId = getRpcScopeContext().organizationId;
      if (
        responseOrganizationId &&
        activeOrganizationId &&
        responseOrganizationId !== activeOrganizationId
      ) {
        throw new RpcError({
          status: 409,
          code: "ORG_CONTEXT_CHANGED",
          message: "The active organization changed. Refresh and try again.",
        });
      }
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        toast({
          title: t("Couldn't save changes"),
          description: payload?.error || t("Failed to update organization"),
          variant: "destructive",
        });
        return;
      }
      await refreshProfile();
      setEditMode(false);
      toast({
        title: t("Organization updated"),
        description: t("Organization updated successfully"),
      });
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to update organization"),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleInvite = async () => {
    if (!inviteEmail.trim() || !organization) return;
    setInviting(true);
    try {
      const result = await authClient.organization.inviteMember({
        organizationId: organization.id,
        email: inviteEmail.trim(),
        role: inviteRole as "admin" | "editor" | "viewer",
      });
      if (result.error) {
        toast({
          title: t("Couldn't save changes"),
          description: result.error.message || t("Failed to send invitation"),
          variant: "destructive",
        });
        return;
      }
      toast({ title: t("Invite sent"), description: t("Invitation sent") });
      setInviteEmail("");
      setInviteOpen(false);
      fetchMembers();
      fetchInvitations();
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to send invitation"),
        variant: "destructive",
      });
    } finally {
      setInviting(false);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!organization) return;
    try {
      await authClient.organization.removeMember({
        organizationId: organization.id,
        memberIdOrEmail: memberId,
      });
      await refreshProfile();
      toast({ title: t("Member removed"), description: t("Member removed") });
      fetchMembers();
    } catch {
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to remove member"),
        variant: "destructive",
      });
    }
  };

  const handleUpdateRole = async (memberId: string, newRole: string) => {
    if (!organization) return false;
    try {
      await authClient.organization.updateMemberRole({
        organizationId: organization.id,
        memberId,
        role: newRole as "admin" | "editor" | "viewer",
      });
      await refreshProfile();
      toast({ title: t("Member updated"), description: t("Role updated") });
      fetchMembers();
      return true;
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to update role"),
        variant: "destructive",
      });
      return false;
    }
  };

  const handleSelectRoleChange = (member: Member, nextRole: string) => {
    if (!isManageableMemberRole(nextRole) || member.role === nextRole) {
      return;
    }

    setPendingRoleChange({
      memberId: member.id,
      memberName: member.user?.name || member.user?.email || t("Unknown"),
      currentRole: member.role,
      nextRole,
    });
  };

  const handleConfirmRoleChange = async () => {
    if (!pendingRoleChange) {
      return;
    }

    setRoleChangeSubmitting(true);
    try {
      const didUpdate = await handleUpdateRole(
        pendingRoleChange.memberId,
        pendingRoleChange.nextRole,
      );
      if (didUpdate) {
        setPendingRoleChange(null);
      }
    } finally {
      setRoleChangeSubmitting(false);
    }
  };

  const handleCancelInvitation = async (invitationId: string) => {
    setCancellingInvitationId(invitationId);
    try {
      await authClient.organization.cancelInvitation({ invitationId });
      toast({
        title: t("Changes saved"),
        description: t("Invitation cancelled"),
      });
      fetchInvitations();
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to cancel invitation"),
        variant: "destructive",
      });
    } finally {
      setCancellingInvitationId(null);
    }
  };

  const handleSaveBaseAmount = async () => {
    setSavingBaseAmount(true);
    try {
      await saveSettings({
        baseRegisterAmount: baseAmount,
        currency: organizationCurrency,
      });
      toast({
        title: t("Financial settings updated"),
        description: formatMoney(baseAmount, organizationCurrency, {
          locale: getLanguage() === "el" ? "el-GR" : "en-US",
        }),
      });
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to save settings"),
        variant: "destructive",
      });
    } finally {
      setSavingBaseAmount(false);
    }
  };

  // Role guard: only admin/owner can access this page (placed after all hooks)
  if (!canManage) {
    return <Navigate to="/dashboard" replace />;
  }

  // GEMI-sourced orgs are still editable; we just show a "from GEMI" tag.
  const gemiSourced =
    metadata.registrySource === "gemi" || metadata.registryManaged;
  const organizationAddress = [
    metadata.street && metadata.streetNumber
      ? `${metadata.street} ${metadata.streetNumber}`
      : metadata.street || "",
    metadata.postalCode && metadata.city
      ? `${metadata.postalCode} ${metadata.city}`
      : metadata.city || metadata.postalCode || "",
    metadata.region ? `${t("Region")} ${metadata.region}` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const memberPendingRemoval =
    members.find((member) => member.id === removeMemberId) || null;
  const removeMemberName =
    memberPendingRemoval?.user?.name ||
    memberPendingRemoval?.user?.email ||
    t("Unknown");
  const removeMemberOrganizationName =
    organization?.companyName || organization?.name || t("Organization");
  const roleChangeDetails = pendingRoleChange
    ? ROLE_EXAMPLES[pendingRoleChange.nextRole]
    : null;

  return (
    <PageTransition>
      <div className="korvin-page">
        <PageHeader
          kicker={t("Manage your organization")}
          title={t("Organization Settings")}
          description={t(
            "Business details, team members, data management and billing.",
          )}
        />
        {/* One stack of SECTIONS — same shell as Account Settings. */}
        <SettingsStack>
          {/* ── Business Details (directly on page, owner-only editing) ── */}
          <SettingsSection
            title={t("Business Details")}
            description={t("Your organization's legal and contact information")}
            actions={
              isOwner ? (
                editMode ? (
                  <>
                    <Button
                      size="settings-action"
                      onClick={handleSaveMetadata}
                      disabled={saving}
                      aria-label={saving ? t("Saving...") : t("Save details")}
                      title={saving ? t("Saving...") : t("Save details")}
                    >
                      <SettingsButtonContent
                        icon={
                          saving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Save className="h-4 w-4" />
                          )
                        }
                        label={saving ? t("Saving...") : t("Save details")}
                        showLabelOnMobile
                      />
                    </Button>
                    <Button
                      variant="outline"
                      size="settings-action"
                      onClick={() => setEditMode(false)}
                      disabled={saving}
                      aria-label={t("Cancel")}
                      title={t("Cancel")}
                    >
                      <SettingsButtonContent
                        icon={<X className="h-4 w-4" />}
                        label={t("Cancel")}
                        showLabelOnMobile
                      />
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="outline"
                    size="settings-action"
                    onClick={() => setEditMode(true)}
                    aria-label={t("Edit")}
                    title={t("Edit")}
                  >
                    <SettingsButtonContent
                      icon={<Pencil className="h-4 w-4" />}
                      label={t("Edit")}
                      showLabelOnMobile
                    />
                  </Button>
                )
              ) : null
            }
          >
            {gemiSourced ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant="secondary"
                    className="border-amber-500/30 bg-amber-500/10"
                  >
                    {t("Registered from GEMI data")}
                  </Badge>
                  <p className="text-sm text-muted-foreground">
                    {t(
                      "These details were pre-filled from GEMI — you can edit them anytime.",
                    )}
                  </p>
                </div>
              </div>
            ) : null}

            <SettingsPanel>
              {/* Fields stay inputs and go disabled outside edit mode, so the
                  row layout doesn't reflow when Edit is toggled. */}
              <SettingsRow
                wideControl
                title={t("Company Name")}
                description={t("The legal name your business trades under.")}
              >
                <Input
                  value={metadata.companyName}
                  onChange={(e) =>
                    setMetadata({ ...metadata, companyName: e.target.value })
                  }
                  disabled={!editMode}
                  aria-label={t("Company Name")}
                />
              </SettingsRow>

              <SettingsRow
                wideControl
                title={t("Tax ID (AFM)")}
                description={t("Printed on every invoice and receipt.")}
              >
                <Input
                  value={metadata.taxId}
                  onChange={(e) =>
                    setMetadata({ ...metadata, taxId: e.target.value })
                  }
                  disabled={!editMode}
                  aria-label={t("Tax ID (AFM)")}
                />
              </SettingsRow>

              <SettingsRow
                wideControl
                title={t("GEMI Number")}
                description={t("Your business registry number.")}
              >
                <Input
                  value={metadata.gemiNumber}
                  onChange={(e) =>
                    setMetadata({ ...metadata, gemiNumber: e.target.value })
                  }
                  disabled={!editMode}
                  aria-label={t("GEMI Number")}
                />
              </SettingsRow>

              <SettingsRow
                wideControl
                title={t("Competent GEMI Service")}
                description={t("The chamber your registration is filed with.")}
              >
                <Input
                  value={metadata.gemiOffice}
                  onChange={(e) =>
                    setMetadata({ ...metadata, gemiOffice: e.target.value })
                  }
                  disabled={!editMode}
                  aria-label={t("Competent GEMI Service")}
                />
              </SettingsRow>

              {/* Stacked + textarea: the activity description runs far longer
                  than the other fields (the full ΚΑΔ wording), so it needs the
                  whole row AND wrapping — a single-line input clips it. */}
              <SettingsRow
                stacked
                title={t("Business Profession")}
                description={t(
                  "The registered activity description for your business.",
                )}
              >
                <Textarea
                  value={metadata.businessProfession}
                  onChange={(e) =>
                    setMetadata({
                      ...metadata,
                      businessProfession: e.target.value,
                    })
                  }
                  disabled={!editMode}
                  rows={2}
                  className="min-h-0 resize-y"
                  aria-label={t("Business Profession")}
                />
              </SettingsRow>

              {/* Address: the autocomplete is far too wide to sit beside its
                  label, so this row stacks. */}
              {editMode ? (
                <SettingsRow
                  stacked
                  title={t("Address")}
                  description={t("Where the business is registered.")}
                >
                  <AddressAutocomplete
                    id="organization-settings-address"
                    address={buildOrganizationAddressValue(
                      metadata,
                      addressLanguage,
                    )}
                    setAddress={(nextAddress) =>
                      setMetadata((prev) => ({
                        ...prev,
                        ...addressValueToOrganizationFields(nextAddress),
                      }))
                    }
                    searchInput={addressSearchInput}
                    setSearchInput={setAddressSearchInput}
                    dialogTitle={t("Address details")}
                    placeholder={t("Enter street address")}
                    disabled={saving}
                    showCountryField={false}
                  />
                </SettingsRow>
              ) : (
                <SettingsRow
                  wideControl
                  title={t("Business Address")}
                  description={t("Where the business is registered.")}
                >
                  <p className="text-sm">{organizationAddress || "—"}</p>
                </SettingsRow>
              )}
            </SettingsPanel>
          </SettingsSection>

          {/* ── Team Members ─────────────────────────────────────── */}
          <SettingsSection
            title={t("Team Members")}
            description={t("Manage who has access to this organization")}
            actions={
              canManage && (
                <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
                  <DialogTrigger asChild>
                    <Button
                      size="settings-action"
                      className={SETTINGS_MOBILE_ICON_BUTTON_CLASS}
                      aria-label={t("Invite Member")}
                      title={
                        atSeatLimit
                          ? t("You've reached your plan's seat limit.")
                          : t("Invite Member")
                      }
                      disabled={atSeatLimit}
                    >
                      <SettingsButtonContent
                        icon={<UserPlus className="h-4 w-4" />}
                        label={t("Invite Member")}
                      />
                    </Button>
                  </DialogTrigger>
                  <FormDialogShell
                    contentClassName="max-w-xl"
                    title={t("Invite Member")}
                    description={t(
                      "Send an invitation to join this organization",
                    )}
                  >
                    <div className="space-y-4">
                      <Field>
                        <FieldLabel htmlFor="invite-email">
                          {t("Email")}
                        </FieldLabel>
                        <Input
                          id="invite-email"
                          type="email"
                          placeholder={t("name@example.com")}
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="invite-role">
                          {t("Role")}
                        </FieldLabel>
                        <Select
                          value={inviteRole}
                          onValueChange={setInviteRole}
                        >
                          <SelectTrigger id="invite-role">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="admin">{t("Admin")}</SelectItem>
                            <SelectItem value="editor">
                              {t("Editor")}
                            </SelectItem>
                            <SelectItem value="viewer">
                              {t("Viewer")}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </Field>
                    </div>
                    <FormDialogFooter className="gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setInviteOpen(false)}
                      >
                        <X className="h-4 w-4" />
                        {t("Cancel")}
                      </Button>
                      <Button
                        type="button"
                        onClick={handleInvite}
                        disabled={inviting || !inviteEmail.trim()}
                      >
                        {inviting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <UserPlus className="h-4 w-4" />
                        )}
                        {t("Send Invitation")}
                      </Button>
                    </FormDialogFooter>
                  </FormDialogShell>
                </Dialog>
              )
            }
          >
            {canManage && atSeatLimit ? (
              <div className="mb-4 flex flex-col gap-2 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                <span className="text-muted-foreground">
                  {t("You're using all")} {seatsUsed}{" "}
                  {t("seats on your plan. Upgrade to invite more members.")}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => navigate("/settings/billing")}
                >
                  {t("Upgrade plan")}
                </Button>
              </div>
            ) : null}
            {membersLoading ? (
              <SettingsPanel>
                <div className="flex items-center justify-center py-8 text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              </SettingsPanel>
            ) : (
              <SettingsPanel>
                {/* Member rows keep their own layout; the panel supplies the
                    frame and the hairlines come from divide-y. */}
                <div className="divide-y divide-border px-4 sm:px-5">
                  {members.map((member) => {
                    const memberDisplayName =
                      member.user?.name || member.user?.email || t("Unknown");
                    const memberInitial =
                      memberDisplayName.trim()[0]?.toUpperCase() ?? "?";
                    const staticRoleBadge =
                      member.role === "owner" ? (
                        <Badge icon={Shield} variant="default">
                          {t("Owner")}
                        </Badge>
                      ) : !canManage ? (
                        <Badge className={ROLE_COLORS[member.role] || ""}>
                          {t(ROLE_LABELS[member.role] || member.role)}
                        </Badge>
                      ) : null;

                    return (
                      <div
                        key={member.id}
                        className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex items-start justify-between gap-3 sm:min-w-0 sm:flex-1 sm:justify-start">
                          <div className="flex min-w-0 items-center gap-3">
                            <Avatar className="h-8 w-8 border border-border bg-secondary">
                              {member.user?.image ? (
                                <AvatarImage
                                  src={member.user.image}
                                  alt={memberDisplayName}
                                  className="object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : null}
                              <AvatarFallback className="text-xs font-medium">
                                {memberInitial}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <p className="text-sm font-medium">
                                {memberDisplayName}
                              </p>
                              {member.user?.name && member.user?.email && (
                                <p className="text-xs text-muted-foreground">
                                  {member.user.email}
                                </p>
                              )}
                            </div>
                          </div>
                          {staticRoleBadge ? (
                            <div className="shrink-0 sm:hidden">
                              {staticRoleBadge}
                            </div>
                          ) : null}
                        </div>
                        <div className="flex w-full flex-wrap items-center gap-2 sm:w-[15rem] sm:min-w-[15rem] sm:justify-end">
                          {staticRoleBadge ? (
                            <div className="hidden sm:block">
                              {staticRoleBadge}
                            </div>
                          ) : canManage ? (
                            <Select
                              value={member.role}
                              onValueChange={(val) =>
                                handleSelectRoleChange(member, val)
                              }
                            >
                              <SelectTrigger className="h-10 w-full text-xs sm:h-8 sm:w-[10rem] sm:min-w-[10rem]">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="admin">
                                  {t("Admin")}
                                </SelectItem>
                                <SelectItem value="editor">
                                  {t("Editor")}
                                </SelectItem>
                                <SelectItem value="viewer">
                                  {t("Viewer")}
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          ) : null}
                          {canManage && member.role !== "owner" && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="text-destructive hover:bg-destructive/10"
                              onClick={() => setRemoveMemberId(member.id)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </SettingsPanel>
            )}
          </SettingsSection>

          <DeleteConfirmDialog
            open={removeMemberId !== null}
            title={t("Remove Member")}
            description={t(
              "This will permanently remove the user from the organization. This action cannot be undone.",
            )}
            itemName={
              <div className="space-y-1">
                <div>
                  <strong>{t("Name")}:</strong> {removeMemberName}
                </div>
                <div>
                  <strong>{t("Organization")}:</strong>{" "}
                  {removeMemberOrganizationName}
                </div>
              </div>
            }
            onConfirm={async () => {
              if (!removeMemberId) {
                return;
              }
              setRemovingMember(true);
              try {
                await handleRemoveMember(removeMemberId);
                setRemoveMemberId(null);
              } finally {
                setRemovingMember(false);
              }
            }}
            onCancel={() => {
              setRemoveMemberId(null);
              setRemovingMember(false);
            }}
            isLoading={removingMember}
            confirmButtonText={t("Remove")}
            loadingButtonText={t("Removing")}
          />

          <Dialog
            open={pendingRoleChange !== null}
            onOpenChange={(isOpen) => {
              if (!isOpen && !roleChangeSubmitting) {
                setPendingRoleChange(null);
              }
            }}
          >
            <FormDialogShell
              contentClassName="max-w-lg"
              title={t("Confirm role change")}
              description={t(
                "Review the role details below before saving this change.",
              )}
            >
              {pendingRoleChange && roleChangeDetails ? (
                <div className="space-y-4 text-sm">
                  <div className="space-y-1 text-foreground">
                    <div>
                      <strong>{t("Name")}:</strong>{" "}
                      {pendingRoleChange.memberName}
                    </div>
                    <div>
                      <strong>{t("Current role")}:</strong>{" "}
                      {t(
                        ROLE_LABELS[pendingRoleChange.currentRole] ||
                          pendingRoleChange.currentRole,
                      )}
                    </div>
                    <div>
                      <strong>{t("New role")}:</strong>{" "}
                      {t(ROLE_LABELS[pendingRoleChange.nextRole])}
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-secondary/20 p-4">
                    <p className="font-medium text-foreground">
                      {t("What this role allows")}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t(roleChangeDetails.summary)}
                    </p>
                    <div className="mt-3 space-y-1 text-sm text-muted-foreground">
                      {roleChangeDetails.examples.map((example) => (
                        <p key={example}>- {t(example)}</p>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              <FormDialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPendingRoleChange(null)}
                  disabled={roleChangeSubmitting}
                >
                  <X className="h-4 w-4" />
                  {t("Cancel")}
                </Button>
                <Button
                  type="button"
                  onClick={handleConfirmRoleChange}
                  disabled={roleChangeSubmitting}
                >
                  {roleChangeSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <UserCheck className="h-4 w-4" />
                  )}
                  {roleChangeSubmitting ? t("Saving") : t("Change Role")}
                </Button>
              </FormDialogFooter>
            </FormDialogShell>
          </Dialog>

          {/* ── Pending Invitations ──────────────────────────────── */}
          {canManage && (
            <SettingsSection
              title={t("Pending Invitations")}
              description={t(
                "Track open invitations and cancel them if needed",
              )}
            >
              {invitationsLoading ? (
                <SettingsPanel>
                  <div className="flex items-center justify-center py-8 text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin" />
                  </div>
                </SettingsPanel>
              ) : pendingInvitations.length === 0 ? (
                <SettingsEmptyState icon={Mail}>
                  {t("No pending invitations")}
                </SettingsEmptyState>
              ) : (
                <div className="space-y-3">
                  {pendingInvitations.map((invitation) => {
                    const inviteRoleLabel = t(
                      ROLE_LABELS[invitation.role] || invitation.role,
                    ).toLowerCase();
                    const inviteRoleClassName =
                      invitation.role === "admin"
                        ? "text-blue-700 dark:text-blue-400"
                        : invitation.role === "editor"
                          ? "text-emerald-700 dark:text-emerald-400"
                          : invitation.role === "viewer"
                            ? "text-amber-700 dark:text-amber-400"
                            : "text-foreground";
                    const formattedExpiresAt = invitation.expiresAt
                      ? new Intl.DateTimeFormat(
                          getLanguage() === "en" ? "en-GB" : "el-GR",
                          {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          },
                        ).format(new Date(invitation.expiresAt))
                      : "—";

                    return (
                      <div
                        key={invitation.id}
                        className="flex flex-col gap-3 py-1 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <DataTableTextStack>
                            <DataTablePrimaryText>
                              <span className="truncate">
                                {invitation.email}
                              </span>{" "}
                              <span className="text-muted-foreground">
                                {t("as")}
                              </span>{" "}
                              <span
                                className={cn(
                                  "font-semibold",
                                  inviteRoleClassName,
                                )}
                              >
                                {inviteRoleLabel}
                              </span>
                            </DataTablePrimaryText>
                            <DataTableSecondaryText className="text-[0.78rem]">
                              {t("Expires")}: {formattedExpiresAt}
                            </DataTableSecondaryText>
                          </DataTableTextStack>
                        </div>
                        <div className="flex items-center sm:justify-end">
                          <Button
                            variant="outline"
                            size="settings-action"
                            className={cn(
                              SETTINGS_MOBILE_ICON_BUTTON_CLASS,
                              "whitespace-nowrap",
                            )}
                            onClick={() =>
                              handleCancelInvitation(invitation.id)
                            }
                            disabled={cancellingInvitationId === invitation.id}
                            aria-label={t("Cancel invitation")}
                            title={t("Cancel invitation")}
                          >
                            <SettingsButtonContent
                              icon={
                                cancellingInvitationId === invitation.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <X className="h-4 w-4" />
                                )
                              }
                              label={t("Cancel invitation")}
                            />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </SettingsSection>
          )}

          {/* ── Cash Register ────────────────────────────────────── */}
          <SettingsCashRegisterSection
            baseAmount={baseAmount}
            currency={organizationCurrency}
            onBaseAmountChange={setBaseAmount}
            onCurrencyChange={setOrganizationCurrency}
            onSave={handleSaveBaseAmount}
            savingBaseAmount={savingBaseAmount}
          />

          {/* ── myDATA (ΑΑΔΕ) credentials (owner/admin) ──────────── */}
          {canManage && <MydataSettingsCard />}

          {/* ── Payments (IRIS/SEPA document QR, owner/admin) ─────── */}
          {canManage && <PaymentSettingsCard />}

          {/* ── Procurement approvals (owner/admin) ───────────────── */}
          {canManage && <ProcurementSettingsCard />}

          {/* ── Online booking page (owner/admin) ─────────────────── */}

          {/* ── Data Management (owner only) ─────────────────────── */}
          {isOwner && <DataManagement />}
        </SettingsStack>
      </div>
    </PageTransition>
  );
};

export default OrganizationSettings;
