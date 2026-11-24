import {
  useEffect,
  useMemo,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";

import CustomerDialog from "@/components/customers/CustomerDialog";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { FilterToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { DialogScrollBody } from "@/components/ui/dialog";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { HorizontalScrollFades } from "@/components/ui/horizontal-scroll-fades";
import { Input } from "@/components/ui/input";
import { MetricTile } from "@/components/ui/metric-tile";
import { MoneyInput } from "@/components/ui/money-input";
import { PhoneInput } from "@/components/ui/phone-input";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChatCircle,
  Clock,
  GripVertical,
  Handshake,
  History,
  Mail,
  NotebookPen,
  Pencil,
  Phone,
  Plus,
  Save,
  Trash2,
  User,
  UserCheck,
  X,
} from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState } from "@/components/ui/state";
import { type FilterValues } from "@/components/ui/table-filters";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { EntityPicker } from "@/components/vehicles/EntityPicker";
import { useAuth } from "@/context/AuthContext";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { useOrgRole } from "@/hooks/useOrgRole";
import {
  addLeadActivity,
  convertLead,
  deleteLead,
  saveLead,
  updateLeadStage,
  type LeadActivityRecord,
  type LeadRecord,
  type LeadStage,
} from "@/lib/crm-storage";
import { toCrmMutationErrorDescription } from "@/lib/crm-error-messages";
import { getLanguage, t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  mapConvexCustomer,
  type ConvexCustomerRow,
  type Customer,
} from "@/lib/storage";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/shared/currency";

const PIPELINE: Array<{ stage: LeadStage; label: string; dotClassName: string }> = [
  { stage: "new", label: "New", dotClassName: "bg-slate-400" },
  { stage: "contacted", label: "Contacted", dotClassName: "bg-sky-500" },
  { stage: "offer", label: "Offer", dotClassName: "bg-amber-500" },
  { stage: "won", label: "Won", dotClassName: "bg-emerald-500" },
  { stage: "lost", label: "Lost", dotClassName: "bg-rose-500" },
];

const SOURCE_LABELS: Record<string, string> = {
  referral: "Referral",
  phone: "Phone",
  walk_in: "Walk-in",
  website: "Website",
  other: "Other",
};

const ACTIVITY_LABELS: Record<string, string> = {
  note: "Note",
  call: "Call",
  email: "Email",
  meeting: "Meeting",
  stage_change: "Stage change",
};

interface LeadForm {
  id?: string;
  customerId: string;
  title: string;
  contactName: string;
  companyName: string;
  phone: string;
  email: string;
  source: string;
  valueEstimate: string;
  nextFollowUpAt: string;
  notes: string;
}

const EMPTY_FORM: LeadForm = {
  customerId: "",
  title: "",
  contactName: "",
  companyName: "",
  phone: "",
  email: "",
  source: "phone",
  valueEstimate: "",
  nextFollowUpAt: "",
  notes: "",
};

const EMPTY_FILTERS: FilterValues = {
  source: [],
  followUp: [],
};

const isClosedStage = (stage: LeadStage) => stage === "won" || stage === "lost";

const formFromLead = (lead: LeadRecord): LeadForm => ({
  id: lead.id,
  customerId: lead.customerId ?? "",
  title: lead.title,
  contactName: lead.contactName ?? "",
  companyName: lead.companyName ?? "",
  phone: lead.phone ?? "",
  email: lead.email ?? "",
  source: lead.source ?? "phone",
  valueEstimate: lead.valueEstimate == null ? "" : String(lead.valueEstimate),
  nextFollowUpAt: lead.nextFollowUpAt ?? "",
  notes: lead.notes ?? "",
});

const approximateNow = () => {
  const now = new Date();
  now.setSeconds(0, 0);
  return now;
};

function NewLeadActivityDialog({
  lead,
  onClose,
}: {
  lead: LeadRecord;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [kind, setKind] = useState<"note" | "call" | "email" | "meeting">("note");
  const [body, setBody] = useState("");
  const [happenedAt, setHappenedAt] = useState<Date | undefined>(approximateNow);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim() || !happenedAt) return;
    setBusy(true);
    try {
      await addLeadActivity(lead.id, kind, body.trim(), happenedAt.getTime());
      onClose();
    } catch (err) {
      toast({
        title: t("Couldn't log the activity"),
        description: toCrmMutationErrorDescription(err, "activity"),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialogShell
      module="crm"
      title={t("New activity")}
      contentClassName="sm:max-w-xl"
    >
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div className="space-y-4 py-2">
          <Field>
            <FieldLabel htmlFor="act-kind">{t("Type")}</FieldLabel>
            <Select value={kind} onValueChange={(value) => setKind(value as typeof kind)}>
              <SelectTrigger id="act-kind">
                <SelectValue placeholder={t("Select type")} />
              </SelectTrigger>
              <SelectContent>
                {(["note", "call", "email", "meeting"] as const).map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(ACTIVITY_LABELS[value])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <DateTimePickerField
              label={t("Date & time")}
              required
              value={happenedAt}
              onChange={setHappenedAt}
              placeholder={t("Pick date & time")}
            />
            <Button
              type="button"
              variant="outline"
              className="sm:w-auto"
              onClick={() => setHappenedAt(approximateNow())}
              disabled={busy}
            >
              <Clock className="h-4 w-4" />
              {t("Now")}
            </Button>
          </div>

          <Field>
            <FieldLabel htmlFor="act-body">{t("What happened?")}</FieldLabel>
            <Textarea
              id="act-body"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder={t("Add a short activity note")}
              rows={4}
              maxLength={4000}
            />
          </Field>
        </div>

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            <X className="h-4 w-4" />
            {t("Cancel")}
          </Button>
          <Button type="submit" disabled={busy || !body.trim() || !happenedAt}>
            <Plus className="h-4 w-4" />
            {busy ? t("Saving...") : t("Log activity")}
          </Button>
        </FormDialogFooter>
      </form>
    </FormDialogShell>
  );
}

function LeadTimeline({ lead }: { lead: LeadRecord }) {
  const { data } = useRpcQuery<LeadActivityRecord[]>(api.crm.listActivities, {
    leadId: lead.id,
  });
  const activities = useMemo(() => data ?? [], [data]);

  if (activities.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("No activity yet.")}</p>;
  }

  return (
    <DialogScrollBody className="max-h-[40vh] pr-1">
      <ul className="space-y-2 pb-1">
        {activities.map((activity) => (
          <li key={activity.id} className="rounded-md border p-2 text-sm">
            <div className="flex items-center justify-between gap-2">
              <Badge variant={activity.kind === "stage_change" ? "outline" : "secondary"}>
                {t(ACTIVITY_LABELS[activity.kind] ?? activity.kind)}
              </Badge>
              <span className="text-xs tabular-nums text-muted-foreground">
                {new Date(activity.happenedAt).toLocaleString(
                  getLanguage() === "el" ? "el-GR" : "en-GB",
                )}
              </span>
            </div>
            {activity.body ? <p className="mt-1">{activity.body}</p> : null}
          </li>
        ))}
      </ul>
    </DialogScrollBody>
  );
}

export default function CrmService() {
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();

  const { data, isPending } = useRpcQuery<LeadRecord[]>(api.crm.listLeads, {}, {
    enabled: hasOrganization,
  });
  const { data: customerRows } = useRpcQuery<ConvexCustomerRow[]>(
    api.customers.listCustomers,
    {},
    { enabled: hasOrganization },
  );
  const serverLeads = useMemo(() => data ?? [], [data]);
  const serverCustomers = useMemo(
    () => (customerRows ?? []).map(mapConvexCustomer),
    [customerRows],
  );

  const [form, setForm] = useState<LeadForm | null>(null);
  const [pendingDelete, setPendingDelete] = useState<LeadRecord | null>(null);
  const [timelineLead, setTimelineLead] = useState<LeadRecord | null>(null);
  const [activityLead, setActivityLead] = useState<LeadRecord | null>(null);
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState<FilterValues>(EMPTY_FILTERS);
  const [busy, setBusy] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<LeadStage | null>(null);
  const [movingLeadId, setMovingLeadId] = useState<string | null>(null);
  const [stageOverrides, setStageOverrides] = useState<Record<string, LeadStage>>({});

  const customers = useMemo(
    () => [
      ...serverCustomers,
      ...extraCustomers.filter(
        (extra) => !serverCustomers.some((customer) => customer.id === extra.id),
      ),
    ],
    [extraCustomers, serverCustomers],
  );

  const customerOptions = useMemo(
    () =>
      customers.map((customer) => ({
        value: customer.id,
        label: customer.company_name || customer.full_name,
        description: [
          customer.company_name ? customer.full_name : null,
          customer.email,
          customer.phone,
        ]
          .filter(Boolean)
          .join(" · "),
        keywords: [
          customer.full_name,
          customer.company_name ?? "",
          customer.email ?? "",
          customer.phone ?? "",
        ],
      })),
    [customers],
  );

  const leadList = useMemo(
    () =>
      serverLeads.map((lead) => ({
        ...lead,
        stage: stageOverrides[lead.id] ?? lead.stage,
      })),
    [serverLeads, stageOverrides],
  );

  useEffect(() => {
    document.title = `LM Korvin - ${t("CRM")}`;
  }, []);

  useEffect(() => {
    setStageOverrides((current) => {
      const next = { ...current };
      let changed = false;
      for (const lead of serverLeads) {
        if (next[lead.id] === lead.stage) {
          delete next[lead.id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [serverLeads]);

  const today = new Date().toISOString().slice(0, 10);
  const metrics = useMemo(() => {
    const open = serverLeads.filter((lead) => !isClosedStage(lead.stage));
    return {
      open: open.length,
      openValue: open.reduce((sum, lead) => sum + (lead.valueEstimate ?? 0), 0),
      won: serverLeads.filter((lead) => lead.stage === "won").length,
      dueToday: open.filter(
        (lead) => lead.nextFollowUpAt && lead.nextFollowUpAt <= today,
      ).length,
    };
  }, [serverLeads, today]);

  const sourceOptions = useMemo(
    () =>
      Object.entries(SOURCE_LABELS).map(([value, label]) => ({
        value,
        label: t(label),
        meta: serverLeads.filter((lead) => lead.source === value).length,
      })),
    [serverLeads],
  );

  const filteredLeads = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    const selectedSources = filters.source ?? [];
    const selectedFollowUps = filters.followUp ?? [];

    return leadList.filter((lead) => {
      const searchable = [
        lead.title,
        lead.contactName,
        lead.companyName,
        lead.phone,
        lead.email,
        lead.notes,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase();
      if (query && !searchable.includes(query)) return false;
      if (selectedSources.length > 0 && !selectedSources.includes(lead.source ?? "other")) {
        return false;
      }
      if (selectedFollowUps.length > 0) {
        const followUpState = isClosedStage(lead.stage)
          ? "closed"
          : !lead.nextFollowUpAt
            ? "unscheduled"
            : lead.nextFollowUpAt <= today
              ? "due"
              : "upcoming";
        if (!selectedFollowUps.includes(followUpState)) return false;
      }
      return true;
    });
  }, [filters, leadList, searchQuery, today]);

  useSetPageActions(
    canEdit ? (
      <Button onClick={() => setForm({ ...EMPTY_FORM })}>
        <Plus className="h-4 w-4" />
        {t("New lead")}
      </Button>
    ) : null,
  );

  const money = (value: number) =>
    formatMoney(value, currencyCode, { locale: getLanguage() === "el" ? "el-GR" : "en-GB" });

  const onSave = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      await saveLead({
        id: form.id,
        customerId: form.customerId || null,
        title: form.title.trim(),
        contactName: form.contactName.trim() || undefined,
        companyName: form.companyName.trim() || undefined,
        phone: form.phone.trim() || undefined,
        email: form.email.trim() || undefined,
        source: form.source || undefined,
        valueEstimate: form.valueEstimate.trim() === "" ? null : Number(form.valueEstimate),
        nextFollowUpAt: form.nextFollowUpAt || null,
        notes: form.notes.trim() || undefined,
      });
      toast({
        title: form.id ? t("Lead updated") : t("Lead created"),
        description: form.id
          ? t("Your changes to the opportunity were saved.")
          : t("The opportunity was added to the sales pipeline."),
      });
      setForm(null);
    } catch (err) {
      toast({
        title: t("Couldn't save the lead"),
        description: toCrmMutationErrorDescription(err, "save"),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const onStage = async (lead: LeadRecord, stage: LeadStage) => {
    setMovingLeadId(lead.id);
    try {
      if (stage === "won") {
        const result = await convertLead(lead.id);
        toast({
          title: t("Lead won!"),
          description: `${t("Customer")}: ${result.customerId}`,
        });
      } else {
        await updateLeadStage(lead.id, stage);
      }
      return true;
    } catch (err) {
      toast({
        title: t("Couldn't update the lead"),
        description: toCrmMutationErrorDescription(err, "update"),
        variant: "destructive",
      });
      return false;
    } finally {
      setMovingLeadId(null);
    }
  };

  const moveLead = async (lead: LeadRecord, stage: LeadStage) => {
    if (!canEdit || lead.stage === stage || movingLeadId === lead.id) return;
    setStageOverrides((current) => ({ ...current, [lead.id]: stage }));
    const succeeded = await onStage(lead, stage);
    if (!succeeded) {
      setStageOverrides((current) => {
        const next = { ...current };
        delete next[lead.id];
        return next;
      });
    }
  };

  const onDelete = async (lead: LeadRecord) => {
    setIsDeleting(true);
    try {
      await deleteLead(lead.id);
      toast({
        title: t("Lead deleted"),
        description: t("The opportunity was removed from the sales pipeline."),
      });
      setPendingDelete(null);
    } catch (err) {
      toast({
        title: t("Couldn't delete the lead"),
        description: toCrmMutationErrorDescription(err, "delete"),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDragStart = (event: DragEvent, lead: LeadRecord) => {
    if (!canEdit) return;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", lead.id);
    setDraggedLeadId(lead.id);
  };

  const handleDrop = (event: DragEvent, stage: LeadStage) => {
    event.preventDefault();
    const leadId = draggedLeadId || event.dataTransfer.getData("text/plain");
    const lead = leadList.find((candidate) => candidate.id === leadId);
    setDraggedLeadId(null);
    setDragOverStage(null);
    if (lead) void moveLead(lead, stage);
  };

  const applyCustomer = (customerId: string | undefined) => {
    const customer = customers.find((candidate) => candidate.id === customerId);
    setForm((current) =>
      current
        ? {
            ...current,
            customerId: customerId ?? "",
            ...(customer
              ? {
                  contactName: customer.full_name,
                  companyName: customer.company_name ?? "",
                  phone: customer.phone ?? "",
                  email: customer.email ?? "",
                }
              : {}),
          }
        : current,
    );
  };

  const handleCustomerCreated = (customer?: Customer) => {
    if (!customer) return;
    setExtraCustomers((current) =>
      current.some((candidate) => candidate.id === customer.id)
        ? current
        : [...current, customer],
    );
    applyCustomer(customer.id);
  };

  const sidecarActions: SidecarAction[] = [
    {
      id: "customer",
      label: t("New customer"),
      icon: OPERATION_MODULE_ICONS.customers,
      render: ({ close }) => (
        <CustomerDialog open onClose={close} onUpdate={handleCustomerCreated} />
      ),
    },
  ];

  const filterSections = [
    {
      key: "source",
      title: t("Source"),
      options: sourceOptions,
    },
    {
      key: "followUp",
      title: t("Next follow-up"),
      options: [
        { value: "due", label: t("Due now") },
        { value: "upcoming", label: t("Upcoming") },
        { value: "unscheduled", label: t("Not scheduled") },
      ],
    },
  ];

  const hasActiveFilters =
    searchQuery.trim().length > 0 || Object.values(filters).some((value) => value.length > 0);

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.crm}
        kicker={t("Track sales leads through the pipeline")}
        title={t("CRM")}
        description={t("Leads, follow-ups and an activity log — from first contact to customer.")}
        showInitialSkeleton={isPending && hasOrganization}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
          />
        }
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState
            description={t("Create your organization first to track sales leads.")}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile title={t("Open leads")} value={String(metrics.open)} icon={Handshake} />
            <MetricTile title={t("Pipeline value")} value={money(metrics.openValue)} icon={ArrowRight} />
            <MetricTile title={t("Won")} value={String(metrics.won)} icon={CheckCircle2} />
            <MetricTile title={t("Follow-ups due")} value={String(metrics.dueToday)} icon={ChatCircle} />
          </div>
        }
      >
        <div className="space-y-4 section-change">
          <SectionHeader title={t("Sales pipeline")} />

          <FilterToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("Search leads")}
            filters={filterSections}
            filterValues={filters}
            onFiltersChange={setFilters}
            summary={t("Showing {{shown}} of {{total}} leads")
              .replace("{{shown}}", String(filteredLeads.length))
              .replace("{{total}}", String(leadList.length))}
          />

          {leadList.length === 0 && !isPending ? (
            <Card>
              <CardContent className="py-10">
                <EmptyState
                  icon={<StaticModuleIcon module="crm" />}
                  title={t("No leads yet")}
                  description={t("Capture your first sales opportunity and move it through the pipeline.")}
                  action={
                    canEdit ? (
                      <Button onClick={() => setForm({ ...EMPTY_FORM })}>
                        <Plus className="h-4 w-4" />
                        {t("New lead")}
                      </Button>
                    ) : null
                  }
                />
              </CardContent>
            </Card>
          ) : filteredLeads.length === 0 ? (
            <Card>
              <CardContent className="py-10">
                <EmptyState
                  icon={<StaticModuleIcon module="crm" />}
                  title={t("No leads match your search")}
                  description={t("Try changing your search or filters.")}
                  action={
                    hasActiveFilters ? (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setSearchQuery("");
                          setFilters(EMPTY_FILTERS);
                        }}
                      >
                        {t("Clear all")}
                      </Button>
                    ) : null
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <HorizontalScrollFades viewportClassName="pb-2">
              <div className="grid min-w-[80rem] grid-cols-5 gap-3">
                {PIPELINE.map(({ stage, label, dotClassName }) => {
                  const column = filteredLeads.filter((lead) => lead.stage === stage);
                  const columnValue = column.reduce(
                    (sum, lead) => sum + (lead.valueEstimate ?? 0),
                    0,
                  );
                  const isDropTarget = dragOverStage === stage;

                  return (
                    <section
                      key={stage}
                      aria-label={t(label)}
                      data-stage={stage}
                      className={cn(
                        "min-h-[22rem] rounded-lg border bg-muted/25 p-2.5 transition-colors duration-fast",
                        isDropTarget && "border-primary/60 bg-primary/5",
                      )}
                      onDragEnter={(event) => {
                        if (!canEdit) return;
                        event.preventDefault();
                        setDragOverStage(stage);
                      }}
                      onDragOver={(event) => {
                        if (!canEdit) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = "move";
                      }}
                      onDragLeave={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                          setDragOverStage(null);
                        }
                      }}
                      onDrop={(event) => handleDrop(event, stage)}
                    >
                      <div className="mb-2.5 flex items-start justify-between gap-2 px-1">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={cn("h-2 w-2 rounded-full", dotClassName)} />
                            <h3 className="text-sm font-semibold">{t(label)}</h3>
                            <span className="font-mono text-xs text-muted-foreground">
                              {column.length}
                            </span>
                          </div>
                          <p className="mt-0.5 pl-4 text-xs tabular-nums text-muted-foreground">
                            {money(columnValue)}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2">
                        {column.length === 0 ? (
                          <div
                            className={cn(
                              "flex min-h-24 items-center justify-center rounded-md border border-dashed px-3 text-center text-xs text-muted-foreground",
                              isDropTarget && "border-primary/50 text-primary",
                            )}
                          >
                            {draggedLeadId ? t("Drop lead here") : t("No leads in this stage")}
                          </div>
                        ) : null}

                        {column.map((lead) => {
                          const overdue =
                            lead.nextFollowUpAt &&
                            !isClosedStage(lead.stage) &&
                            lead.nextFollowUpAt <= today;
                          const isDragging = draggedLeadId === lead.id;
                          const isMoving = movingLeadId === lead.id;
                          const hasContactIdentity = Boolean(
                            lead.companyName || lead.contactName,
                          );
                          const sourceLabel = lead.source
                            ? t(SOURCE_LABELS[lead.source] ?? lead.source)
                            : null;
                          const followUpLabel = lead.nextFollowUpAt
                            ? new Date(
                                `${lead.nextFollowUpAt}T00:00:00`,
                              ).toLocaleDateString(
                                getLanguage() === "el" ? "el-GR" : "en-GB",
                                {
                                  day: "2-digit",
                                  month: "short",
                                  year: "numeric",
                                },
                              )
                            : null;

                          return (
                            <Card
                              key={lead.id}
                              data-lead-id={lead.id}
                              draggable={canEdit && !isMoving}
                              onDragStart={(event) => handleDragStart(event, lead)}
                              onDragEnd={() => {
                                setDraggedLeadId(null);
                                setDragOverStage(null);
                              }}
                              className={cn(
                                "group isolate overflow-hidden border-border/80 bg-card shadow-sm transition-[box-shadow,opacity] duration-fast",
                                canEdit &&
                                  "cursor-grab active:cursor-grabbing",
                                !isDragging && "hover:shadow-md",
                                isDragging && "opacity-40",
                                isMoving && "pointer-events-none opacity-60",
                              )}
                            >
                              <CardContent className="p-0">
                                <div className="flex items-start gap-2.5 px-3 pb-3 pt-3.5">
                                  {canEdit ? (
                                    <GripVertical
                                      data-lead-drag-grip
                                      className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/45 transition-colors group-hover:text-primary/70"
                                      aria-hidden="true"
                                    />
                                  ) : null}
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-start justify-between gap-2">
                                      <h4
                                        className="line-clamp-2 min-w-0 text-[0.925rem] font-semibold leading-5 tracking-[-0.01em] text-foreground"
                                        title={lead.title}
                                      >
                                        {lead.title}
                                      </h4>
                                      {lead.customerId ? (
                                        <Tooltip>
                                          <TooltipTrigger asChild>
                                            <span
                                              role="img"
                                              tabIndex={0}
                                              aria-label={t("Customer linked")}
                                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/5 text-primary outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                            >
                                              <UserCheck className="h-3.5 w-3.5" />
                                            </span>
                                          </TooltipTrigger>
                                          <TooltipContent>
                                            {t("Customer linked")}
                                          </TooltipContent>
                                        </Tooltip>
                                      ) : null}
                                    </div>

                                    {sourceLabel ? (
                                      <Badge
                                        icon={null}
                                        variant="outline"
                                        className="mt-2 max-w-full border-primary/15 bg-primary/5 px-1.5 py-0 text-[0.65rem] font-medium text-primary"
                                      >
                                        <span className="truncate">{sourceLabel}</span>
                                      </Badge>
                                    ) : null}
                                  </div>
                                </div>

                                <div
                                  data-lead-contact-details
                                  className="w-full space-y-1.5 border-t border-border/60 px-3 py-2.5"
                                >
                                  {lead.companyName ? (
                                    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                                      <Building2
                                        className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70"
                                        aria-hidden="true"
                                      />
                                      <span
                                        className="truncate"
                                        title={lead.companyName}
                                      >
                                        {lead.companyName}
                                      </span>
                                    </div>
                                  ) : null}
                                  {lead.contactName ? (
                                    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                                      <User
                                        className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70"
                                        aria-hidden="true"
                                      />
                                      <span
                                        className="truncate"
                                        title={lead.contactName}
                                      >
                                        {lead.contactName}
                                      </span>
                                    </div>
                                  ) : null}
                                  {!hasContactIdentity ? (
                                    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                                      <User
                                        className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70"
                                        aria-hidden="true"
                                      />
                                      <span className="min-w-0 leading-4">
                                        {t("No contact assigned")}
                                      </span>
                                    </div>
                                  ) : null}
                                  {lead.email ? (
                                    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                                      <Mail
                                        className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70"
                                        aria-hidden="true"
                                      />
                                      <span className="truncate" title={lead.email}>
                                        {lead.email}
                                      </span>
                                    </div>
                                  ) : null}
                                  {lead.phone ? (
                                    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                                      <Phone
                                        className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70"
                                        aria-hidden="true"
                                      />
                                      <span className="truncate" title={lead.phone}>
                                        {lead.phone}
                                      </span>
                                    </div>
                                  ) : null}
                                </div>

                                <div className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border/60 bg-muted/20 px-3 py-2.5">
                                  <div className="min-w-0">
                                    <span className="sr-only">
                                      {t("Value estimate")}
                                    </span>
                                    {lead.valueEstimate != null ? (
                                      <p className="truncate text-base font-semibold tracking-[-0.02em] tabular-nums text-foreground">
                                        {money(lead.valueEstimate)}
                                      </p>
                                    ) : (
                                      <p className="text-xs leading-4 text-muted-foreground">
                                        {t("No value estimate")}
                                      </p>
                                    )}
                                  </div>
                                  {followUpLabel ? (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <span
                                          tabIndex={0}
                                          aria-label={`${t("Next follow-up")}: ${followUpLabel}`}
                                          className={cn(
                                            "inline-flex max-w-28 items-center gap-1.5 rounded-full border border-border/70 bg-background px-2 py-1 text-[0.68rem] font-medium tabular-nums text-muted-foreground outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                                            overdue &&
                                              "border-destructive/25 bg-destructive/5 text-destructive",
                                          )}
                                        >
                                          <CalendarDays className="h-3 w-3 shrink-0" />
                                          <span className="truncate">{followUpLabel}</span>
                                        </span>
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        {t("Next follow-up")}: {followUpLabel}
                                      </TooltipContent>
                                    </Tooltip>
                                  ) : null}
                                </div>
                              </CardContent>

                              {canEdit ? (
                                <CardFooter
                                  className="border-t border-border/60 p-1 pt-1"
                                  onDragStart={(event) => event.stopPropagation()}
                                >
                                  <div className="grid w-full grid-cols-4 gap-2">
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          type="button"
                                          draggable={false}
                                          size="icon"
                                          variant="ghost"
                                          className="h-10 w-full min-w-0 lg:h-8"
                                          onClick={() => setTimelineLead(lead)}
                                          aria-label={t("Open activity")}
                                        >
                                          <History className="h-4 w-4" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent>{t("Activity")}</TooltipContent>
                                    </Tooltip>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          type="button"
                                          draggable={false}
                                          size="icon"
                                          variant="ghost"
                                          className="h-10 w-full min-w-0 lg:h-8"
                                          onClick={() => setActivityLead(lead)}
                                          aria-label={t("New activity")}
                                        >
                                          <NotebookPen className="h-4 w-4" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent>{t("New activity")}</TooltipContent>
                                    </Tooltip>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          type="button"
                                          draggable={false}
                                          size="icon"
                                          variant="ghost"
                                          className="h-10 w-full min-w-0 lg:h-8"
                                          onClick={() => setForm(formFromLead(lead))}
                                          aria-label={t("Edit lead")}
                                        >
                                          <Pencil className="h-4 w-4" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent>{t("Edit")}</TooltipContent>
                                    </Tooltip>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          type="button"
                                          draggable={false}
                                          size="icon"
                                          variant="ghost"
                                          className="h-10 w-full min-w-0 lg:h-8 text-destructive hover:text-destructive"
                                          onClick={() => setPendingDelete(lead)}
                                          aria-label={t("Delete lead")}
                                        >
                                          <Trash2 className="h-4 w-4" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent>{t("Delete")}</TooltipContent>
                                    </Tooltip>
                                  </div>
                                </CardFooter>
                              ) : null}
                            </Card>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            </HorizontalScrollFades>
          )}
        </div>
      </ServicePageShell>

      <DialogSidecarHost
        open={form !== null}
        onOpenChange={(open) => {
          if (!open) setForm(null);
        }}
        actions={sidecarActions}
      >
        {form ? (
          <FormDialogShell
            module="crm"
            title={form.id ? t("Edit lead") : t("New lead")}
            contentClassName="max-w-2xl"
          >
            <form onSubmit={onSave} className="flex min-h-0 flex-1 flex-col">
              <div className="grid gap-4 py-2 sm:grid-cols-2">
                <Field className="sm:col-span-2">
                  <FieldLabel>{t("Customer / client")}</FieldLabel>
                  <EntityPicker
                    options={customerOptions}
                    value={form.customerId || undefined}
                    onChange={applyCustomer}
                    placeholder={t("Select an existing customer")}
                    searchPlaceholder={t("Search customers")}
                    emptyLabel={t("No customers found")}
                    clearLabel={t("No linked customer")}
                  />
                </Field>

                <Field className="sm:col-span-2">
                  <FieldLabel htmlFor="lead-title">
                    {t("Title")} <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <Input
                    id="lead-title"
                    value={form.title}
                    onChange={(event) =>
                      setForm((current) =>
                        current ? { ...current, title: event.target.value } : current,
                      )
                    }
                    placeholder={t("e.g. Fleet service contract")}
                    maxLength={300}
                    required
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="lead-contact">{t("Contact name")}</FieldLabel>
                  <Input
                    id="lead-contact"
                    value={form.contactName}
                    onChange={(event) =>
                      setForm((current) =>
                        current ? { ...current, contactName: event.target.value } : current,
                      )
                    }
                    placeholder={t("Enter contact name")}
                    maxLength={200}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="lead-company">{t("Company")}</FieldLabel>
                  <Input
                    id="lead-company"
                    value={form.companyName}
                    onChange={(event) =>
                      setForm((current) =>
                        current ? { ...current, companyName: event.target.value } : current,
                      )
                    }
                    placeholder={t("Enter company name")}
                    maxLength={200}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="lead-phone">{t("Phone")}</FieldLabel>
                  <PhoneInput
                    id="lead-phone"
                    value={form.phone}
                    onChange={(event) =>
                      setForm((current) =>
                        current ? { ...current, phone: event.target.value } : current,
                      )
                    }
                    placeholder={t("Enter phone number")}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="lead-email">{t("Email")}</FieldLabel>
                  <Input
                    id="lead-email"
                    type="email"
                    value={form.email}
                    onChange={(event) =>
                      setForm((current) =>
                        current ? { ...current, email: event.target.value } : current,
                      )
                    }
                    placeholder={t("Enter email address")}
                    maxLength={320}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="lead-source">{t("Source")}</FieldLabel>
                  <Select
                    value={form.source}
                    onValueChange={(value) =>
                      setForm((current) =>
                        current ? { ...current, source: value } : current,
                      )
                    }
                  >
                    <SelectTrigger id="lead-source">
                      <SelectValue placeholder={t("Select lead source")} />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(SOURCE_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {t(label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="lead-value">{t("Value estimate")}</FieldLabel>
                  <MoneyInput
                    id="lead-value"
                    inputMode="decimal"
                    value={form.valueEstimate}
                    onChange={(event) =>
                      setForm((current) =>
                        current ? { ...current, valueEstimate: event.target.value } : current,
                      )
                    }
                    placeholder="0.00"
                    min="0"
                  />
                </Field>
                <DatePickerField
                  className="sm:col-span-2"
                  label={t("Next follow-up")}
                  valueType="string"
                  value={form.nextFollowUpAt}
                  onChange={(value) =>
                    setForm((current) =>
                      current ? { ...current, nextFollowUpAt: value } : current,
                    )
                  }
                  placeholder={t("Pick a follow-up date")}
                />
                <Field className="sm:col-span-2">
                  <FieldLabel htmlFor="lead-notes">{t("Notes")}</FieldLabel>
                  <Textarea
                    id="lead-notes"
                    rows={4}
                    value={form.notes}
                    onChange={(event) =>
                      setForm((current) =>
                        current ? { ...current, notes: event.target.value } : current,
                      )
                    }
                    placeholder={t("Add context, requirements or next steps")}
                    maxLength={4000}
                  />
                </Field>
              </div>

              <FormDialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setForm(null)}
                  disabled={busy}
                >
                  <X className="h-4 w-4" />
                  {t("Cancel")}
                </Button>
                <Button type="submit" disabled={busy || !form.title.trim()}>
                  {form.id ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {busy
                    ? t("Saving...")
                    : form.id
                      ? t("Update lead")
                      : t("Create lead")}
                </Button>
              </FormDialogFooter>
            </form>
          </FormDialogShell>
        ) : null}
      </DialogSidecarHost>

      <DeleteConfirmDialog
        open={pendingDelete !== null}
        title={t("Delete lead")}
        description={t(
          "This lead will be permanently deleted. This action cannot be undone.",
        )}
        itemName={pendingDelete?.title}
        onConfirm={() => {
          if (pendingDelete) void onDelete(pendingDelete);
        }}
        onCancel={() => setPendingDelete(null)}
        isLoading={isDeleting}
      />

      <DialogSidecarHost
        open={activityLead !== null}
        onOpenChange={(open) => {
          if (!open) setActivityLead(null);
        }}
        actions={[]}
      >
        {activityLead ? (
          <NewLeadActivityDialog
            lead={activityLead}
            onClose={() => setActivityLead(null)}
          />
        ) : null}
      </DialogSidecarHost>

      <DialogSidecarHost
        open={timelineLead !== null}
        onOpenChange={(open) => {
          if (!open) setTimelineLead(null);
        }}
        actions={
          timelineLead && canEdit
            ? [
                {
                  id: "activity",
                  label: t("New activity"),
                  icon: Plus,
                  render: ({ close }) => (
                    <NewLeadActivityDialog lead={timelineLead} onClose={close} />
                  ),
                },
              ]
            : []
        }
      >
        {timelineLead ? (
          <FormDialogShell
            module="crm"
            title={timelineLead.title}
            description={`${t("Activity log")} · ${t(
              PIPELINE.find((item) => item.stage === timelineLead.stage)?.label ??
                timelineLead.stage,
            )}`}
            contentClassName="sm:max-w-lg"
            scrollBody={false}
          >
            <LeadTimeline lead={timelineLead} />
            <FormDialogFooter>
              <Button variant="outline" onClick={() => setTimelineLead(null)}>
                <X />
                {t("Close")}
              </Button>
            </FormDialogFooter>
          </FormDialogShell>
        ) : null}
      </DialogSidecarHost>
    </>
  );
}
