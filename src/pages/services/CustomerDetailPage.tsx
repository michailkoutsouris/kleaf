import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CalendarDays,
  Pencil,
  ShoppingCart,
  Sparkles,
  X,
} from "@/components/ui/phosphor-icons";

import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
import CustomerDialog from "@/components/customers/CustomerDialog";
import PurchaseHistory from "@/components/customers/PurchaseHistory";
import { ProfileAvatarButton } from "@/components/profile-avatar/ProfileAvatarButton";
import { ProfileAvatarEditorDialog } from "@/components/profile-avatar/ProfileAvatarEditorDialog";
import {
  CustomerCountryFigure,
  CustomerSegmentBadge,
  formatCustomerDate,
  getCustomerAddress,
  getCustomerTypeMeta,
} from "@/components/customers/customer-ui";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Sparkline } from "@/components/ui/metric-charts";
import { MetricTile } from "@/components/ui/metric-tile";
import { monthlySeries } from "@/lib/metric-series";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { Breadcrumbs, DetailFacts, FactList } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { formatDate, formatLocale, formatNumber, formatTimeAgo, useBusinessTimeZone } from "@/lib/formats";
import { businessCountryAlpha3 } from "@/lib/business-countries";
import { t } from "@/lib/i18n";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { updateCustomerAvatar, type Customer, type CustomerSaleRecord } from "@/lib/storage";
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
    country: row.country || businessCountryAlpha3(),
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
  const { formatAmount } = useOrganizationCurrency();
  const navigate = useNavigate();
  const { customerId } = useParams();
  const { toast } = useToast();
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
      { enabled: hasValidCustomerId },
    );
  const { data: salesQueryData, isPending: customerSalesInitialLoading } =
    useRpcQuery(
      api.customerSales.listCustomerSales,
      {},
      { enabled: hasValidCustomerId },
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
    hasValidCustomerId &&
    (customerInitialLoading || customerSalesInitialLoading);
  const hasResolvedCustomerDetail =
    customerQueryData !== undefined && salesQueryData !== undefined;
  const locale = formatLocale(); // memo key: formats changed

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
      await updateCustomerAvatar(customer.id, null);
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
        label: formatDate(date, { day: "numeric", month: "short", year: "2-digit" }),
        revenue: 0,
      };

      existing.revenue += Number(sale.amount ?? 0);
      byDate.set(key, existing);
    });

    return [...byDate.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([, value]) => value);
  }, [locale, sales]);

  const businessTimeZone = useBusinessTimeZone(); // memo key: a month is this zone's
  const spentByMonth = useMemo(
    () => monthlySeries(sales, (sale) => sale.date, (sale) => Number(sale.amount ?? 0)),
    [sales, businessTimeZone],
  );

  const chartAverage = useMemo(() => {
    if (chartData.length === 0) return 0;
    const total = chartData.reduce((sum, d) => sum + d.revenue, 0);
    return total / chartData.length;
  }, [chartData]);

  const breadcrumb = (
    <Breadcrumbs
      items={[
        { label: t("Customers"), to: "/operations/customers" },
        ...(customer ? [{ label: customer.full_name }] : []),
      ]}
    />
  );

  const handleEdit = () => {
    if (!customer) return;
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
  };

  // The page-level action sits in the page head.
  useSetPageActions(
    customer ? (
      <>
        <Button onClick={handleEdit}>
          <Pencil className="h-4 w-4" />
          {t("Edit customer")}
        </Button>
      </>
    ) : null,
  );

  if (!hasValidCustomerId) {
    return (
      <ServicePageShell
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

  const notRecorded = <span className="font-normal text-muted-foreground">{t("Not recorded")}</span>;
  const consentBadge = customer ? (
    <Badge variant={customer.marketing_consent ? "default" : "outline"} icon={null}>
      {customer.marketing_consent ? t("Granted") : t("Not granted")}
    </Badge>
  ) : null;

  return (
    <>
      <ServicePageShell
        breadcrumbs={breadcrumb}
        media={
          customer ? (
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
              onUpdate={() => setAvatarDialogOpen(true)}
              onRemove={handleRemoveAvatar}
              ariaLabel={t("Change profile photo")}
            />
          ) : undefined
        }
        title={
          customer ? (
            <span className="inline-flex flex-wrap items-center gap-2.5">
              <span>{customer.full_name}</span>
              <CustomerSegmentBadge segment={customer.customer_segment} />
            </span>
          ) : (
            t("Customers")
          )
        }
        description={
          customer ? (
            <DetailFacts
              items={[
                { label: t("Code"), value: <span className="font-mono tabular-nums">{customer.id}</span> },
                ...(customerTypeMeta ? [{ label: t("Type"), value: customerTypeMeta.label }] : []),
                ...(customer.notes ? [{ label: t("Notes"), value: customer.notes }] : []),
              ]}
            />
          ) : undefined
        }
        showInitialSkeleton={isLoading}
        metrics={
          customer ? (
            <div className="korvin-metric-grid">
              <MetricTile
                title={t("Total Spent")}
                value={<span className="font-mono tabular-nums">{formatAmount(customer.total_purchases)}</span>}
                hint={t("By month")}
                chart={<Sparkline values={spentByMonth} />}
                icon={ShoppingCart}
                onSelect={() => setHistoryOpen(true)}
              />
              <MetricTile
                title={t("Avg. Purchase")}
                value={<span className="font-mono tabular-nums">{formatAmount(customer.average_purchase_value)}</span>}
                hint={t("{{count}} purchases").replace("{{count}}", formatNumber(sales.length))}
                icon={Sparkles}
                onSelect={() => setHistoryOpen(true)}
              />
              <MetricTile
                title={t("Customer since")}
                value={<span className="font-mono tabular-nums">{formatCustomerDate(customer.customer_since)}</span>}
                hint={customer.customer_since ? formatTimeAgo(customer.customer_since) : undefined}
                icon={CalendarDays}
              />
              <MetricTile
                title={t("Last Purchase")}
                value={<span className="font-mono tabular-nums">{formatCustomerDate(customer.last_purchase_date)}</span>}
                hint={customer.last_purchase_date ? formatTimeAgo(customer.last_purchase_date) : undefined}
                icon={ShoppingCart}
                onSelect={() => setHistoryOpen(true)}
              />
            </div>
          ) : undefined
        }
        showFatalError={!isLoading && hasResolvedCustomerDetail && !customer}
        fatalErrorTitle={t("No customer found")}
        fatalErrorDescription={t("This customer record could not be located.")}
        fatalErrorAction={
          <Button onClick={() => navigate("/operations/customers")}>
            <ArrowLeft className="h-4 w-4" />
            {t("Back to customers")}
          </Button>
        }
      >
        {customer ? (
          <div className="flex flex-col gap-[var(--section-gap)]">
            {/* ── Sales over time ──────────────────────────────── */}
            <section>
              <Card className="min-w-0">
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
                    averageLabel={formatAmount(chartAverage)}
                    data={chartData.map((d) => ({
                      label: d.label,
                      value: d.revenue,
                    }))}
                    formatValue={(v) => formatAmount(v)}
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
                      />
                    </CardContent>
                  </>
                )}
              </Card>
            </section>

            {/* ── The record's facts ───────────────────────────── */}
            <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle>{t("Business details")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FactList
                    items={[
                      { label: t("Company"), value: customer.company_name || t("Independent account") },
                      { label: t("Tax ID"), value: customer.tax_id || notRecorded },
                      { label: t("Tax Office"), value: customer.tax_office || notRecorded },
                    ]}
                  />
                </CardContent>
              </Card>

              {/* The marketing-consent badge sits on the preferred contact method. */}
              <Card>
                <CardHeader>
                  <CardTitle>{t("Contact details")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FactList
                    items={[
                      {
                        label: t("Email"),
                        value: (
                          <>
                            <span className="min-w-0 [overflow-wrap:anywhere]">{customer.email || notRecorded}</span>
                            {customer.preferred_contact_method === "email" ? consentBadge : null}
                          </>
                        ),
                      },
                      {
                        label: t("Phone"),
                        value: (
                          <>
                            <span>{customer.phone ? formatPhoneDisplayValue(customer.phone) || customer.phone : notRecorded}</span>
                            {customer.preferred_contact_method === "phone" ? consentBadge : null}
                          </>
                        ),
                      },
                      { label: t("Customer since"), value: formatCustomerDate(customer.customer_since) },
                    ]}
                  />
                </CardContent>
              </Card>

              {/* C. Address details, as text */}
              <Card className="flex flex-col">
                <CardHeader>
                  <CardTitle>{t("Address details")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col">
                  <CustomerCountryFigure
                    fullAddress={getCustomerAddress(customer)}
                    country={customer.country}
                    className="flex-1"
                  />
                </CardContent>
              </Card>
            </section>
          </div>
        ) : null}
      </ServicePageShell>

      {customer ? (
        <CustomerDialog
          open={dialogOpen}
          onClose={handleCloseDialog}
          customer={customer}
          onUpdate={() => {}}
        />
      ) : null}

      {customer ? (
        <ProfileAvatarEditorDialog
          open={avatarDialogOpen}
          onOpenChange={setAvatarDialogOpen}
          title={t("Profile photo")}
          localImage={{ kind: "customer", id: customer.id }}
          onSave={async (image, localImageUrl) => {
            await updateCustomerAvatar(customer.id, image);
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

export default CustomerDetailPage;
