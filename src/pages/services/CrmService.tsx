import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import { useSearchParams } from "react-router-dom";

import CustomerDialog from "@/components/customers/CustomerDialog";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { ACTION_TONES, ActionsDialog } from "@/components/ui/actions-dialog";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { FilterToolbar, type FilterValues } from "@/components/ui/data-table/data-table-toolbar";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { DialogScrollBody } from "@/components/ui/dialog";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { HorizontalScrollFades } from "@/components/ui/horizontal-scroll-fades";
import { Input } from "@/components/ui/input";
import { Breakdown, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal, shareOfTotal } from "@/components/ui/metric-tile";
import { MoneyInput } from "@/components/ui/money-input";
import { PhoneInput } from "@/components/ui/phone-input";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChatCircle,
  CircleOff,
  Clock,
  FileText,
  GripVertical,
  Handshake,
  History,
  MoreHorizontal,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState, StaleDataNotice } from "@/components/ui/state";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { EntityPicker } from "@/components/vehicles/EntityPicker";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { businessToday, formatDate, formatNumber } from "@/lib/formats";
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
import { t } from "@/lib/i18n";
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

// A stage takes a colour only for how a lead ended; an open stage is neutral.
const PIPELINE: Array<{
  stage: LeadStage;
  label: string;
  /** What it means for a lead to be here, in the Move lead dialog. */
  description: string;
  dotClassName: string;
  tone: keyof typeof ACTION_TONES;
  icon: typeof Handshake;
}> = [
  { stage: "new", label: "New", description: "Just captured: nobody has been in touch yet.", dotClassName: "bg-muted-foreground/50", tone: "neutral", icon: Plus },
  { stage: "contacted", label: "Contacted", description: "You have been in touch.", dotClassName: "bg-muted-foreground/50", tone: "neutral", icon: ChatCircle },
  { stage: "offer", label: "Offer", description: "An offer is with them.", dotClassName: "bg-muted-foreground/50", tone: "neutral", icon: FileText },
  { stage: "won", label: "Won", description: "They said yes. The lead becomes a customer.", dotClassName: "bg-success", tone: "success", icon: CheckCircle2 },
  { stage: "lost", label: "Lost", description: "It did not go through.", dotClassName: "bg-destructive", tone: "danger", icon: CircleOff },
];

/** The More actions option that opens the activity log; the others are stages. */
const OPEN_ACTIVITY = "open-activity";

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
  version?: number;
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
  version: lead.version,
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

  // Why the activity was refused, under the note; cleared as it is typed.
  const [bodyError, setBodyError] = useState<string>();
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim()) {
      setBodyError(t("Say what happened."));
      bodyRef.current?.focus();
      return;
    }
    if (!happenedAt) return;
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
      title={t("New activity")}
      contentClassName="sm:max-w-xl"
    >
      {/* noValidate: the fields report their own errors, in the interface language. */}
      <form onSubmit={submit} noValidate>
        <div className="grid gap-4">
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
              onClick={() => setHappenedAt(approximateNow())}
              disabled={busy}
            >
              <Clock />
              {t("Now")}
            </Button>
          </div>

          <Field>
            <FieldLabel htmlFor="act-body">
              {t("What happened?")} <span className="korvin-dialog-required">*</span>
            </FieldLabel>
            <Textarea
              ref={bodyRef}
              id="act-body"
              value={body}
              onChange={(event) => {
                setBody(event.target.value);
                if (bodyError) setBodyError(undefined);
              }}
              placeholder={t("Add a short activity note")}
              rows={4}
              maxLength={4000}
              aria-required="true"
              aria-invalid={bodyError ? true : undefined}
              aria-describedby={bodyError ? "act-body-error" : undefined}
            />
            {bodyError ? <FieldError id="act-body-error">{bodyError}</FieldError> : null}
          </Field>
        </div>

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            <X />
            {t("Cancel")}
          </Button>
          <Button type="submit" loading={busy} disabled={!happenedAt}>
            <Plus />
            {t("Log activity")}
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
    <DialogScrollBody className="max-h-[40vh]">
      <ul className="divide-y divide-border">
        {activities.map((activity) => (
          <li key={activity.id} className="py-2.5 text-sm first:pt-0">
            <div className="flex items-center justify-between gap-2">
              <Badge variant={activity.kind === "stage_change" ? "outline" : "secondary"}>
                {t(ACTIVITY_LABELS[activity.kind] ?? activity.kind)}
              </Badge>
              <span className="text-xs tabular-nums text-muted-foreground">
                {formatDate(activity.happenedAt, { dateStyle: "short", timeStyle: "medium" })}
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
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();

  const { data, isPending, error, refetch } = useRpcQuery<LeadRecord[]>(api.crm.listLeads, {});
  const { data: customerRows } = useRpcQuery<ConvexCustomerRow[]>(
    api.customers.listCustomers,
    {},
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
  // The lead whose stage is being chosen in the Move lead dialog, and the stage picked.
  const [movingFor, setMovingFor] = useState<LeadRecord | null>(null);
  const [moveTo, setMoveTo] = useState<string | null>(null);
  // Shown under the title once a save is refused for it, and cleared as it is typed.
  const [titleError, setTitleError] = useState<string>();
  const leadFormRef = useRef<HTMLFormElement>(null);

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

  // A link to one lead (Needs attention's due follow-ups) opens it to edit.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedLeadId = searchParams.get("lead");
  useEffect(() => {
    const linked = linkedLeadId ? serverLeads.find((lead) => lead.id === linkedLeadId) : undefined;
    if (!linked) return;
    setTitleError(undefined);
    setForm(formFromLead(linked));
    setSearchParams({}, { replace: true });
  }, [linkedLeadId, serverLeads, setSearchParams]);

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

  const today = businessToday();
  const metrics = useMemo(() => {
    const open = serverLeads.filter((lead) => !isClosedStage(lead.stage));
    return {
      total: serverLeads.length,
      lost: serverLeads.filter((lead) => lead.stage === "lost").length,
      open: open.length,
      openValue: open.reduce((sum, lead) => sum + (lead.valueEstimate ?? 0), 0),
      won: serverLeads.filter((lead) => lead.stage === "won").length,
      // The open leads whose follow-up is today or past, the longest waiting first.
      dueToday: open
        .filter((lead) => lead.nextFollowUpAt && lead.nextFollowUpAt <= today)
        .sort((left, right) => left.nextFollowUpAt!.localeCompare(right.nextFollowUpAt!)),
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
    <Button
      onClick={() => {
        setTitleError(undefined);
        setForm({ ...EMPTY_FORM });
      }}
    >
      <AnimatedAddIcon />
      {t("New lead")}
    </Button>,
  );

  const money = (value: number) =>
    formatMoney(value, currencyCode);

  const openLead = (lead?: LeadRecord) => {
    setTitleError(undefined);
    setForm(lead ? formFromLead(lead) : { ...EMPTY_FORM });
  };

  const onSave = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!form) return;
    if (!form.title.trim()) {
      setTitleError(t("Title is required"));
      leadFormRef.current?.querySelector<HTMLElement>("#lead-title")?.focus();
      return;
    }
    setBusy(true);
    try {
      const saved = await saveLead({
        id: form.id,
        version: form.version,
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
          actions: [toastLinks.lead(saved.id)],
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
          actions: [toastLinks.customer(result.customerId)],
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
    if (lead.stage === stage || movingLeadId === lead.id) return;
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
        actions: [toastLinks.history()],
      });
      setPendingDelete(null);
      // It was deleted from its own dialog: that closes with it.
      setForm((current) => (current?.id === lead.id ? null : current));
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
        title={t("CRM")}
        showInitialSkeleton={isPending}
        initialSkeleton={<ServicePageInitialSkeleton metricsCount={4} />}
        showFatalError={Boolean(error) && data === undefined}
        onRetry={() => void refetch()}
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              variant="progress"
              title={t("Open leads")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.open)}</span>}
              unit={ofTotal(formatNumber(metrics.total))}
              chart={<Meter part={metrics.open} total={metrics.total} />}
              icon={Handshake}
              onSelect={() => setFilters(EMPTY_FILTERS)}
            />
            <MetricTile
              title={t("Pipeline value")}
              value={<span className="font-mono tabular-nums">{money(metrics.openValue)}</span>}
              icon={ArrowRight}
              onSelect={() => setFilters(EMPTY_FILTERS)}
            />
            <MetricTile
              variant="breakdown"
              title={t("Won")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.won)}</span>}
              chart={
                <Breakdown
                  segments={[
                    { key: "won", label: t("Won"), value: metrics.won, display: formatNumber(metrics.won), tone: "success" },
                    { key: "lost", label: t("Lost"), value: metrics.lost, display: formatNumber(metrics.lost), tone: "danger" },
                  ]}
                />
              }
              icon={CheckCircle2}
            />
            <MetricTile
              variant="attention"
              title={t("Follow-ups due")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.dueToday.length)}</span>}
              items={metrics.dueToday.map((lead) => ({
                key: lead.id,
                label: lead.title,
                detail: formatDate(lead.nextFollowUpAt, { day: "numeric", month: "short" }),
              }))}
              hint={shareOfTotal(metrics.dueToday.length, metrics.open)}
              icon={ChatCircle}
              onSelect={() => setFilters({ ...EMPTY_FILTERS, followUp: ["due"] })}
            />
          </div>
        }
      >
        {error && data !== undefined ? <StaleDataNotice /> : null}
        {leadList.length === 0 ? (
          <DataTableZeroState
            icon={<StaticModuleIcon module="crm" />}
            title={t("No leads yet")}
            description={t("Capture your first sales opportunity and move it through the pipeline.")}
            action={
              <Button onClick={() => openLead()}>
                <Plus />
                {t("New lead")}
              </Button>
            }
          />
        ) : (
          <div className="space-y-4">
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

            {filteredLeads.length === 0 ? (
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
                          <X />
                          {t("Clear all")}
                        </Button>
                      ) : null
                    }
                  />
                </CardContent>
              </Card>
            ) : (
              <HorizontalScrollFades className="korvin-bleed" viewportClassName="pb-2">
                {/* Five stages fit a 1440px window; a narrower one scrolls the board sideways. */}
                <div className="grid min-w-[62rem] grid-cols-5 gap-3">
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
                          "min-h-[22rem] rounded-lg border border-border bg-secondary/40 p-2 transition-colors duration-fast",
                          isDropTarget && "border-primary/60 bg-accent-soft",
                        )}
                        onDragEnter={(event) => {
                          event.preventDefault();
                          setDragOverStage(stage);
                        }}
                        onDragOver={(event) => {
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
                        {/* The stage's name is never cut: its value drops under it in a narrow column. */}
                        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 px-1.5 pt-1">
                          <div className="flex items-center gap-2">
                            <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", dotClassName)} />
                            <h2 className="text-[0.8125rem] font-semibold">{t(label)}</h2>
                            <span className="font-mono text-xs text-muted-foreground">
                              {column.length}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                            {money(columnValue)}
                          </span>
                        </div>

                        <div className="space-y-2">
                          {column.length === 0 ? (
                            <p
                              className={cn(
                                "px-3 py-6 text-center text-xs text-muted-foreground",
                                isDropTarget && "text-primary-hover",
                              )}
                            >
                              {draggedLeadId ? t("Drop lead here") : t("No leads in this stage")}
                            </p>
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
                              ? formatDate(new Date(
                                  `${lead.nextFollowUpAt}T00:00:00`,
                                ), {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                  })
                              : null;
                            /** One line of who the lead is and how to reach them. */
                            const contactLine = (Icon: typeof User, text: string) => (
                              <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                                <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate" title={text}>{text}</span>
                              </div>
                            );

                            return (
                              <Card
                                key={lead.id}
                                data-lead-id={lead.id}
                                draggable={!isMoving}
                                onDragStart={(event) => handleDragStart(event, lead)}
                                onDragEnd={() => {
                                  setDraggedLeadId(null);
                                  setDragOverStage(null);
                                }}
                                className={cn(
                                  // At rest a hairline; it lifts only while it is being dragged.
                                  "group cursor-grab overflow-hidden transition-opacity duration-fast active:cursor-grabbing",
                                  isDragging && "opacity-40",
                                  isMoving && "pointer-events-none opacity-60",
                                )}
                              >
                                <CardContent className="p-0">
                                  <div className="flex items-start gap-2 px-3 pb-2.5 pt-3">
                                    <GripVertical
                                      data-lead-drag-grip
                                      className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/50"
                                      aria-hidden="true"
                                    />
                                    <div className="min-w-0 flex-1 space-y-1.5">
                                      <div className="flex items-start justify-between gap-2">
                                        <h3
                                          className="line-clamp-2 min-w-0 text-[0.8125rem] font-semibold leading-5 text-foreground"
                                          title={lead.title}
                                        >
                                          {lead.title}
                                        </h3>
                                        {lead.customerId ? (
                                          <Tooltip>
                                            <TooltipTrigger asChild>
                                              <span
                                                role="img"
                                                tabIndex={0}
                                                aria-label={t("Customer linked")}
                                                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground"
                                              >
                                                <UserCheck className="h-4 w-4" />
                                              </span>
                                            </TooltipTrigger>
                                            <TooltipContent>
                                              {t("Customer linked")}
                                            </TooltipContent>
                                          </Tooltip>
                                        ) : null}
                                      </div>

                                      {sourceLabel ? (
                                        <Badge icon={null} variant="secondary" className="max-w-full">
                                          <span className="truncate">{sourceLabel}</span>
                                        </Badge>
                                      ) : null}
                                    </div>
                                  </div>

                                  <div
                                    data-lead-contact-details
                                    className="w-full space-y-1 border-t border-border px-3 py-2"
                                  >
                                    {lead.companyName ? contactLine(Building2, lead.companyName) : null}
                                    {lead.contactName ? contactLine(User, lead.contactName) : null}
                                    {!hasContactIdentity ? contactLine(User, t("No contact assigned")) : null}
                                    {lead.email ? contactLine(Mail, lead.email) : null}
                                    {lead.phone ? contactLine(Phone, lead.phone) : null}
                                  </div>

                                  {/* The value is never cut: the follow-up drops to its own line when both do not fit. */}
                                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-border px-3 py-2">
                                    <div className="shrink-0">
                                      <span className="sr-only">
                                        {t("Value estimate")}
                                      </span>
                                      {lead.valueEstimate != null ? (
                                        <p className="font-mono text-[0.8125rem] font-semibold tabular-nums text-foreground">
                                          {money(lead.valueEstimate)}
                                        </p>
                                      ) : (
                                        <p className="text-xs text-muted-foreground">
                                          {t("No value estimate")}
                                        </p>
                                      )}
                                    </div>
                                    {followUpLabel ? (
                                      // Red only once the day has come: a follow-up that is due.
                                      <Badge
                                        variant={overdue ? "destructive" : "outline"}
                                        icon={CalendarDays}
                                        data-tip={t("Next follow-up")}
                                        className="tabular-nums"
                                      >
                                        <span className="sr-only">{t("Next follow-up")}: </span>
                                        {followUpLabel}
                                      </Badge>
                                    ) : null}
                                  </div>
                                </CardContent>

                                <CardFooter
                                  className="justify-between border-t border-border p-1"
                                  onDragStart={(event) => event.stopPropagation()}
                                >
                                  {/* The two frequent actions; the activity log and moving the
                                      lead (the keyboard's way to do what dragging does) are behind More actions. */}
                                  <Button
                                    type="button"
                                    draggable={false}
                                    size="icon-sm"
                                    variant="ghost"
                                    onClick={() => setActivityLead(lead)}
                                    aria-label={t("New activity")}
                                  >
                                    <NotebookPen />
                                  </Button>
                                  <div className="flex items-center">
                                    <Button
                                      type="button"
                                      draggable={false}
                                      size="icon-sm"
                                      variant="ghost"
                                      onClick={() => openLead(lead)}
                                      aria-label={t("Edit lead")}
                                    >
                                      <Pencil />
                                    </Button>
                                    <Button
                                      type="button"
                                      draggable={false}
                                      size="icon-sm"
                                      variant="ghost"
                                      onClick={() => {
                                        setMoveTo(null);
                                        setMovingFor(lead);
                                      }}
                                      aria-label={t("More actions")}
                                    >
                                      <MoreHorizontal />
                                    </Button>
                                  </div>
                                </CardFooter>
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
        )}
      </ServicePageShell>

      <ActionsDialog
        open={movingFor !== null}
        onClose={() => setMovingFor(null)}
        title={t("More actions")}
        description={movingFor?.title}
        sections={[
          {
            key: "activity",
            title: t("Activity log"),
            options: [
              {
                key: OPEN_ACTIVITY,
                icon: History,
                accent: ACTION_TONES.neutral,
                title: t("Open activity"),
                description: t("Every call, email, meeting and note so far."),
              },
            ],
          },
          {
            key: "stage",
            title: t("Move lead"),
            options: PIPELINE.map(({ stage, label, description, tone, icon }) => ({
              key: stage,
              icon,
              accent: ACTION_TONES[tone],
              title: t(label),
              description: t(description),
              enabled: movingFor?.stage !== stage,
              reason: t("The lead is in this stage."),
            })),
          },
        ]}
        selectedKey={moveTo}
        onSelect={setMoveTo}
        onSubmit={() => {
          const lead = movingFor;
          if (!lead || !moveTo) return;
          setMovingFor(null);
          if (moveTo === OPEN_ACTIVITY) setTimelineLead(lead);
          else void moveLead(lead, moveTo as LeadStage);
        }}
        submitLabel={moveTo === OPEN_ACTIVITY ? t("Open activity") : t("Move lead")}
      />

      <DialogSidecarHost
        open={form !== null}
        onOpenChange={(open) => {
          if (!open) setForm(null);
        }}
        actions={sidecarActions}
      >
        {form ? (
          <FormDialogShell
            title={form.id ? t("Edit lead") : t("New lead")}
            contentClassName="max-w-3xl"
          >
            {/* noValidate: the fields report their own errors, in the interface language. */}
            <form ref={leadFormRef} onSubmit={onSave} noValidate>
              <FieldSection title={t("Lead")}>
                <Field>
                  <FieldLabel htmlFor="lead-title">
                    {t("Title")} <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <Input
                    id="lead-title"
                    value={form.title}
                    onChange={(event) => {
                      setForm((current) =>
                        current ? { ...current, title: event.target.value } : current,
                      );
                      if (titleError) setTitleError(undefined);
                    }}
                    placeholder={t("e.g. Fleet service contract")}
                    maxLength={300}
                    aria-required="true"
                    aria-invalid={titleError ? true : undefined}
                    aria-describedby={titleError ? "lead-title-error" : undefined}
                  />
                  {titleError ? <FieldError id="lead-title-error">{titleError}</FieldError> : null}
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="lead-value">{t("Value estimate")}</FieldLabel>
                    <MoneyInput
                      id="lead-value"
                      inputMode="decimal"
                      value={form.valueEstimate}
                      onChange={(event) =>
                        setForm((current) =>
                          current ? { ...current, valueEstimate: event.target.value } : current,
                        )}
                      placeholder="0.00"
                      min="0"
                    />
                  </Field>
                  <DatePickerField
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
                </div>
              </FieldSection>

              {/* Picking a customer fills the contact; a lead with none is typed in. */}
              <FieldSection title={t("Contact")}>
                <Field>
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
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="lead-contact">{t("Contact name")}</FieldLabel>
                    <Input
                      id="lead-contact"
                      value={form.contactName}
                      onChange={(event) =>
                        setForm((current) =>
                          current ? { ...current, contactName: event.target.value } : current,
                        )}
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
                        )}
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
                        )}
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
                        )}
                      placeholder={t("Enter email address")}
                      maxLength={320}
                    />
                  </Field>
                </div>
              </FieldSection>

              <FieldSection title={t("Notes")}>
                <Field>
                  <FieldLabel htmlFor="lead-notes" className="sr-only">{t("Notes")}</FieldLabel>
                  <Textarea
                    id="lead-notes"
                    rows={3}
                    value={form.notes}
                    onChange={(event) =>
                        setForm((current) =>
                          current ? { ...current, notes: event.target.value } : current,
                        )}
                    placeholder={t("Add context, requirements or next steps")}
                    maxLength={4000}
                  />
                </Field>
              </FieldSection>

              <FormDialogFooter>
                {/* Deleting is set apart at the leading edge, and always asks first. */}
                {form.id ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="mr-auto text-destructive hover:text-destructive"
                    disabled={busy}
                    onClick={() => {
                      const lead = serverLeads.find((candidate) => candidate.id === form.id);
                      if (lead) setPendingDelete(lead);
                    }}
                  >
                    <Trash2 />
                    {t("Delete lead")}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setForm(null)}
                  disabled={busy}
                >
                  <X />
                  {t("Cancel")}
                </Button>
                <Button type="submit" loading={busy}>
                  {form.id ? <Save /> : <Plus />}
                  {form.id ? t("Update lead") : t("Create lead")}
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
          timelineLead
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
            title={timelineLead.title}
            description={`${t("Activity log")} · ${t(
              PIPELINE.find((item) => item.stage === timelineLead.stage)?.label ??
                timelineLead.stage,
            )}`}
            contentClassName="sm:max-w-lg"
            scrollBody={false}
            allowDismiss
          >
            <LeadTimeline lead={timelineLead} />
            <FormDialogFooter>
              <Button type="button" variant="outline" onClick={() => setTimelineLead(null)}>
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
