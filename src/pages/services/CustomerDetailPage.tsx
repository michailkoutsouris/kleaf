import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { format } from "date-fns";
import { el, enUS } from "date-fns/locale";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  ChevronRight,
  Landmark,
  Mail,
  NotebookPen,
  Pencil,
  Phone,
  ShoppingCart,
  Sparkles,
  X,
  type LucideIcon,
} from "@/components/ui/phosphor-icons";

import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
import { ChartCardSurface } from "@/components/dashboard/ChartCardSurface";
import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import CustomerDialog from "@/components/customers/CustomerDialog";
import PurchaseHistory from "@/components/customers/PurchaseHistory";
import { ProfileAvatarButton } from "@/components/profile-avatar/ProfileAvatarButton";
import { ProfileAvatarEditorDialog } from "@/components/profile-avatar/ProfileAvatarEditorDialog";
import {
  CustomerCountryFigure,
  CustomerSegmentBadge,
  formatCustomerCurrency,
  formatCustomerDate,
  getCustomerAddress,
  getCustomerTypeMeta,
} from "@/components/customers/customer-ui";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { MetricTile } from "@/components/ui/metric-tile";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { useAuth } from "@/context/AuthContext";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useToast } from "@/hooks/use-toast";
import { useOrgRole } from "@/hooks/useOrgRole";
import { getLanguage, t } from "@/lib/i18n";
import { createClientMutationId, rpcMutation } from "@/lib/rpc-client";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { Customer, CustomerSaleRecord } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { api } from "@/lib/rpc-api";
import { formatPhoneDisplayValue, normalizePhoneToE164 } from "@/shared/phone";

type CustomerQueryRecord = {
  publicId: string;
  customerType?: Customer["customer_type"];
  fullName: string;
  avatarUrl?: string | null;
  companyName?: string;
  taxId?: string;
  taxOffice?: string;
  email?: string;
  phone?: string;
  countryCode?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  country?: string;
  customerSince?: string;
  lastPurchaseDate?: string;
  totalPurchases?: number;
  totalVisits?: number;
  averagePurchaseValue?: number;
  customerSegment?: Customer["customer_segment"];
  preferredContactMethod?: Customer["preferred_contact_method"];
  marketingConsent?: boolean;
  notes?: string;
  isActive?: boolean;
  createdAt: number;
  updatedAt?: number;
};

// Safe ISO string — `new Date(bad).toISOString()` throws a RangeError (Firefox:
// "invalid date", V8: "Invalid time value") when the input is missing/invalid,
// which previously crashed the whole customer page. Falls back to "now".
function toIsoOrNow(value: unknown): string {
  const date = new Date(value as string | number | Date);
  return Number.isNaN(date.getTime())
    ? new Date().toISOString()
    : date.toISOString();
}

function mapCustomerRecord(row: CustomerQueryRecord): Customer {
  return {
    id: row.publicId,
    store_id: 0,
    customer_type: row.customerType ?? "individual",
    full_name: row.fullName ?? row.companyName ?? "",
    avatar_url: row.avatarUrl ?? null,
    company_name: row.companyName ?? null,
    tax_id: row.taxId ?? null,
    tax_office: row.taxOffice ?? null,
    email: row.email ?? null,
    phone:
      normalizePhoneToE164(row.phone, {
        country: row.country,
        countryCode: row.countryCode,
      }) ||
      row.phone ||
      null,
    address: row.address ?? null,
    city: row.city ?? null,
    postal_code: row.postalCode ?? null,
    country: row.country ?? "GRC",
    customer_since: row.customerSince ?? toIsoOrNow(row.createdAt),
    last_purchase_date: row.lastPurchaseDate ?? null,
    total_purchases: Number(row.totalPurchases ?? 0),
    total_visits: Number(row.totalVisits ?? 0),
    average_purchase_value: Number(row.averagePurchaseValue ?? 0),
    customer_segment: row.customerSegment ?? "new",
    preferred_contact_method: row.preferredContactMethod ?? "email",
    marketing_consent: Boolean(row.marketingConsent),
    notes: row.notes ?? null,
    is_active: row.isActive !== false,
    created_at: toIsoOrNow(row.createdAt),
    updated_at: toIsoOrNow(row.updatedAt ?? row.createdAt),
    created_by: 0,
  };
}

const CustomerDetailPage = () => {
  const navigate = useNavigate();
  const { customerId } = useParams();
  const { hasOrganization } = useAuth();
  const { toast } = useToast();
  const { canEdit } = useOrgRole();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [avatarDialogOpen, setAvatarDialogOpen] = useState(false);
  const [avatarOverrideUrl, setAvatarOverrideUrl] = useState<
    string | null | undefined
  >(undefined);
  const [historyOpen, setHistoryOpen] = useState(false);

  const parsedCustomerId = customerId?.trim() ?? "";
  const hasValidCustomerId = parsedCustomerId.length > 0;

  const { data: customerQueryData, isPending: customerInitialLoading } =
    useRpcQuery(
      api.customers.getCustomer,
      { id: parsedCustomerId },
      { enabled: hasOrganization && hasValidCustomerId },
    );
  const { data: salesQueryData, isPending: customerSalesInitialLoading } =
    useRpcQuery(
      api.customerSales.listCustomerSales,
      {},
      { enabled: hasOrganization && hasValidCustomerId },
    );

  const customer = useMemo(
    () =>
      customerQueryData
        ? mapCustomerRecord(customerQueryData as CustomerQueryRecord)
        : null,
    [customerQueryData],
  );
  const sales = useMemo(
    () =>
      ((salesQueryData ?? []) as CustomerSaleRecord[]).filter(
        (sale) => sale.customerId === parsedCustomerId,
      ),
    [parsedCustomerId, salesQueryData],
  );
  const isLoading =
    hasOrganization &&
    hasValidCustomerId &&
    (customerInitialLoading || customerSalesInitialLoading);
  const hasResolvedCustomerDetail =
    customerQueryData !== undefined && salesQueryData !== undefined;
  const locale = getLanguage() === "el" ? el : enUS;

  useEffect(() => {
    document.title = customer
      ? `LM Korvin - ${customer.full_name}`
      : `LM Korvin - ${t("Customers")}`;
  }, [customer]);

  const customerTypeMeta = useMemo(
    () => (customer ? getCustomerTypeMeta(customer.customer_type) : null),
    [customer],
  );
  const customerInitials = useMemo(() => {
    if (!customer) return "";
    return (customer.full_name ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase();
  }, [customer]);
  const displayedAvatarUrl =
    avatarOverrideUrl !== undefined ? avatarOverrideUrl : customer?.avatar_url;

  useEffect(() => {
    setAvatarOverrideUrl(undefined);
  }, [customer?.id, customer?.avatar_url]);

  const handleRemoveAvatar = async () => {
    if (!customer) {
      return;
    }

    try {
      await rpcMutation(api.customers.updateCustomerAvatar, {
        id: customer.id,
        storageId: null,
        clientMutationId: createClientMutationId(),
      });
      setAvatarOverrideUrl(null);
      toast({
        title: t("Avatar removed"),
        description: t("The profile photo has been removed."),
      });
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error
            ? t(error.message)
            : t("The profile photo could not be removed."),
        variant: "destructive",
      });
    }
  };

  const chartData = useMemo(() => {
    const byDate = new Map<string, { label: string; revenue: number }>();

    sales.forEach((sale) => {
      if (!sale.date) return;

      const date = new Date(sale.date);
      if (Number.isNaN(date.getTime())) return;

      const key = sale.date.slice(0, 10); // YYYY-MM-DD
      const existing = byDate.get(key) ?? {
        label: format(date, "d MMM yy", { locale }),
        revenue: 0,
      };

      existing.revenue += Number(sale.amount ?? 0);
      byDate.set(key, existing);
    });

    return [...byDate.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([, value]) => value);
  }, [locale, sales]);

  const chartAverage = useMemo(() => {
    if (chartData.length === 0) return 0;
    const total = chartData.reduce((sum, d) => sum + d.revenue, 0);
    return total / chartData.length;
  }, [chartData]);

  const breadcrumb = (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <Link
        to="/operations"
        className="transition-colors hover:text-foreground"
      >
        {t("Operations")}
      </Link>
      <ChevronRight className="h-4 w-4" />
      <Link
        to="/operations/customers"
        className="transition-colors hover:text-foreground"
      >
        {t("Customers")}
      </Link>
      {customer ? (
        <>
          <ChevronRight className="h-4 w-4" />
          <span className="text-foreground">{customer.full_name}</span>
        </>
      ) : null}
    </div>
  );

  const handleEdit = () => {
    if (!customer) return;
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
  };

  // Only Purchase History + Edit in the navbar; return button lives in page header
  useSetPageActions(
    customer ? (
      <>
        {canEdit ? (
          <Button onClick={handleEdit}>
            <Pencil className="h-4 w-4" />
            {t("Edit customer")}
          </Button>
        ) : null}
      </>
    ) : null,
  );

  if (!hasValidCustomerId) {
    return (
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.customers}
        title={t("Customers")}
        breadcrumbs={breadcrumb}
        showFatalError
        fatalErrorTitle={t("No customer found")}
        fatalErrorDescription={t("This customer record could not be located.")}
        fatalErrorAction={
          <Button onClick={() => navigate("/operations/customers")}>
            <ArrowLeft className="h-4 w-4" />
            {t("Back to customers")}
          </Button>
        }
      />
    );
  }

  // Build subheading: account type + note on a single line
  const subheading = customer ? (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      {customerTypeMeta ? <span>{customerTypeMeta.label}</span> : null}
      {customer.notes ? (
        <>
          <span className="text-border">·</span>
          <span className="line-clamp-1">{customer.notes}</span>
        </>
      ) : null}
    </span>
  ) : null;

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.customers}
        breadcrumbs={breadcrumb}
        title={
          customer ? (
            <span className="inline-flex items-center gap-4">
              <span className="shrink-0">
                <ProfileAvatarButton
                  imageUrl={displayedAvatarUrl}
                  name={customer.full_name}
                  fallback={
                    displayedAvatarUrl ? (
                      customerInitials
                    ) : customerTypeMeta ? (
                      <customerTypeMeta.icon className="h-6 w-6" />
                    ) : (
                      customerInitials
                    )
                  }
                  localImage={{ kind: "customer", id: customer.id }}
                  onUpdate={
                    canEdit ? () => setAvatarDialogOpen(true) : undefined
                  }
                  onRemove={canEdit ? handleRemoveAvatar : undefined}
                  ariaLabel={t("Change profile photo")}
                />
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="inline-flex items-center gap-2.5">
                  <span>{customer.full_name}</span>
                  <CustomerSegmentBadge
                    segment={customer.customer_segment}
                    className="h-8 px-3.5 text-sm font-medium"
                  />
                </span>
                <span className="inline-flex flex-wrap items-center gap-2 text-sm font-normal text-muted-foreground">
                  <span className="font-mono tabular-nums text-[0.78rem] uppercase tracking-[0.04em]">
                    {customer.id}
                  </span>
                  <span className="text-border">·</span>
                  {customerTypeMeta ? (
                    <span>{customerTypeMeta.label}</span>
                  ) : null}
                  {customer.notes ? (
                    <>
                      <span className="text-border">·</span>
                      <span className="line-clamp-1">{customer.notes}</span>
                    </>
                  ) : null}
                </span>
              </span>
            </span>
          ) : (
            t("Customers")
          )
        }
        description={customer ? undefined : subheading}
        showInitialSkeleton={isLoading}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
            contentHeightClassName="h-[540px]"
          />
        }
        showFatalError={!isLoading && hasResolvedCustomerDetail && hasOrganization && !customer}
        fatalErrorTitle={t("No customer found")}
        fatalErrorDescription={t("This customer record could not be located.")}
        fatalErrorAction={
          <Button onClick={() => navigate("/operations/customers")}>
            <ArrowLeft className="h-4 w-4" />
            {t("Back to customers")}
          </Button>
        }
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState
            description={t(
              "Create your organization first to start building customer records and sales history.",
            )}
          />
        }
      >
        {customer ? (
          <div className="flex flex-col gap-[var(--section-gap)]">
            {/* ── Metrics + chart ──────────────────────────────── */}
            <section className="grid gap-4 xl:grid-cols-4">
              {/* Left: 4 metric tiles stacked vertically (1/4 width) */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-1">
                <MetricTile
                  title={t("Total Spent")}
                  value={
                    <span className="font-mono tabular-nums">
                      {formatCustomerCurrency(customer.total_purchases)}
                    </span>
                  }
                  icon={ShoppingCart}
                />
                <MetricTile
                  title={t("Avg. Purchase")}
                  value={
                    <span className="font-mono tabular-nums">
                      {formatCustomerCurrency(customer.average_purchase_value)}
                    </span>
                  }
                  icon={Sparkles}
                />
                <MetricTile
                  title={t("Customer since")}
                  value={
                    <span className="font-mono tabular-nums">
                      {formatCustomerDate(customer.customer_since)}
                    </span>
                  }
                  icon={CalendarDays}
                />
                <MetricTile
                  title={t("Last Purchase")}
                  value={
                    <span className="font-mono tabular-nums">
                      {formatCustomerDate(customer.last_purchase_date)}
                    </span>
                  }
                  icon={ShoppingCart}
                />
              </div>

              {/* Right: Sales chart — 3/4 width, full height */}
              <ChartCardSurface className="min-w-0 xl:col-span-3">
                {chartData.length > 0 ? (
                  <ValueLineBarChart
                    title={t("Customer sales")}
                    description={t("Revenue per transaction date")}
                    headerAction={
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setHistoryOpen(true)}
                      >
                        <ShoppingCart className="h-4 w-4" />
                        {t("Purchase History")}
                      </Button>
                    }
                    averageLabel={formatCustomerCurrency(chartAverage)}
                    data={chartData.map((d) => ({
                      label: d.label,
                      value: d.revenue,
                    }))}
                    formatValue={(v) => formatCustomerCurrency(v)}
                    className="h-full"
                  />
                ) : (
                  <>
                    <CardHeader>
                      <CardTitle>{t("Customer sales")}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <EmptyState
                        density="compact"
                        icon={<StaticModuleIcon module="sales" className="h-10 w-10" />}
                        title={t("No recorded sales yet")}
                        description={t(
                          "Sales linked to this customer will start building the chart automatically.",
                        )}
                        className="border-0 bg-secondary/25 py-12"
                      />
                    </CardContent>
                  </>
                )}
              </ChartCardSurface>
            </section>

            {/* ── 3-column info row ───────────────────────────── */}
            <section className="grid gap-4 lg:grid-cols-3">
              {/* A. Business details */}
              <Card>
                <CardHeader>
                  <CardTitle>{t("Business details")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <DetailRow
                    label={t("Company")}
                    value={customer.company_name || t("Independent account")}
                    icon={Building2}
                  />
                  <DetailRow
                    label={t("Tax ID")}
                    value={customer.tax_id || t("Not recorded")}
                    icon={NotebookPen}
                  />
                  <DetailRow
                    label={t("Tax Office")}
                    value={customer.tax_office || t("Not recorded")}
                    icon={Landmark}
                  />
                </CardContent>
              </Card>

              {/* B. Contact details — marketing badge on preferred method */}
              <Card>
                <CardHeader>
                  <CardTitle>{t("Contact details")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <DetailRow
                    label={t("Email")}
                    value={customer.email || t("Not recorded")}
                    icon={Mail}
                    suffix={
                      customer.preferred_contact_method === "email" ? (
                        <Badge
                          variant={
                            customer.marketing_consent ? "default" : "outline"
                          }
                          className={cn(
                            "self-center shrink-0 text-[0.65rem]",
                            customer.marketing_consent
                              ? "bg-primary/15 text-primary border-primary/25"
                              : "text-muted-foreground",
                          )}
                        >
                          {customer.marketing_consent
                            ? t("Granted")
                            : t("Not granted")}
                        </Badge>
                      ) : undefined
                    }
                  />
                  <DetailRow
                    label={t("Phone")}
                    value={
                      customer.phone
                        ? formatPhoneDisplayValue(customer.phone) ||
                          customer.phone
                        : t("Not recorded")
                    }
                    icon={Phone}
                    suffix={
                      customer.preferred_contact_method === "phone" ? (
                        <Badge
                          variant={
                            customer.marketing_consent ? "default" : "outline"
                          }
                          className={cn(
                            "self-center shrink-0 text-[0.65rem]",
                            customer.marketing_consent
                              ? "bg-primary/15 text-primary border-primary/25"
                              : "text-muted-foreground",
                          )}
                        >
                          {customer.marketing_consent
                            ? t("Granted")
                            : t("Not granted")}
                        </Badge>
                      ) : undefined
                    }
                  />
                  <DetailRow
                    label={t("Customer since")}
                    value={formatCustomerDate(customer.customer_since)}
                    icon={CalendarDays}
                  />
                </CardContent>
              </Card>

              {/* C. Address details with map */}
              <Card className="flex flex-col">
                <CardHeader>
                  <CardTitle>{t("Address details")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col">
                  <CustomerCountryFigure
                    address={customer.address}
                    fullAddress={getCustomerAddress(customer)}
                    city={customer.city}
                    postalCode={customer.postal_code}
                    country={customer.country}
                    className="min-h-[160px] flex-1"
                  />
                </CardContent>
              </Card>
            </section>
          </div>
        ) : (
          <LoadingState
            className="rounded-[1.5rem] py-12"
            label={t("Loading customer workspace...")}
          />
        )}
      </ServicePageShell>

      {customer && canEdit ? (
        <CustomerDialog
          open={dialogOpen}
          onClose={handleCloseDialog}
          customer={customer}
          onUpdate={() => {}}
        />
      ) : null}

      {customer && canEdit ? (
        <ProfileAvatarEditorDialog
          open={avatarDialogOpen}
          onOpenChange={setAvatarDialogOpen}
          title={t("Profile photo")}
          localImage={{ kind: "customer", id: customer.id }}
          onSave={async (storageId, localImageUrl) => {
            await rpcMutation(api.customers.updateCustomerAvatar, {
              id: customer.id,
              storageId,
              clientMutationId: createClientMutationId(),
            });
            setAvatarOverrideUrl(localImageUrl);
          }}
        />
      ) : null}

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <FormDialogShell
          contentClassName="max-w-3xl"
          title={t("Purchase History")}
          description={customer?.full_name}
        >
          {customer ? <PurchaseHistory customerId={customer.id} /> : null}
          <FormDialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setHistoryOpen(false)}
            >
              <X className="h-4 w-4" />
              {t("Close")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    </>
  );
};

function DetailRow({
  label,
  value,
  icon: Icon,
  suffix,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  suffix?: ReactNode;
}) {
  return (
    <div className="relative isolate flex items-start gap-3 overflow-hidden rounded-md border border-border bg-secondary/25 px-3 py-3">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-2 -bottom-1 z-0 text-foreground/[0.04]"
        style={{ perspective: "400px" }}
      >
        <Icon
          className="h-24 w-24"
          strokeWidth={0.8}
          style={{
            transform: "rotateX(12deg) rotateY(-20deg) rotateZ(8deg)",
            maskImage: "linear-gradient(135deg, transparent 5%, black 55%)",
            WebkitMaskImage:
              "linear-gradient(135deg, transparent 5%, black 55%)",
          }}
        />
      </div>
      <div className="relative z-10 rounded-md border border-border bg-card p-1.5 text-muted-foreground">
        <Icon className="h-4 w-4" />
      </div>
      <div className="relative z-10 min-w-0 flex-1">
        <p className="korvin-eyebrow">
          {label}
        </p>
        <p
          className={cn(
            "mt-1 text-sm font-medium text-foreground",
            value === t("Not recorded") && "text-muted-foreground",
          )}
        >
          {value}
        </p>
      </div>
      {suffix && <div className="relative z-10">{suffix}</div>}
    </div>
  );
}

export default CustomerDetailPage;
