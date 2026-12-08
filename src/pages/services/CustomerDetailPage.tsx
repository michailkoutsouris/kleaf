import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeftIcon, CalendarBlankIcon, PencilIcon, ShoppingCartIcon, SparkleIcon, FileMagnifyingGlassIcon } from "@/components/ui/phosphor-icons";

import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
import CustomerDialog from "@/components/customers/CustomerDialog";
import PurchaseHistoryDialog from "@/components/customers/PurchaseHistory";
import { useCustomer, useCustomerSales } from "@/components/customers/customer-data";
import { RecordPhoto } from "@/components/profile-avatar/RecordPhoto";
import {
  CustomerSegmentBadge,
  formatCustomerDate,
  CUSTOMER_TYPE,
  customerLabel,
  customerSubLabel,
} from "@/components/customers/customer-ui";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricTile } from "@/components/ui/metric-tile";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { Breadcrumbs, DetailFacts, FactList } from "@/components/ui/page-header";
import { EmptyState, ZeroState } from "@/components/ui/state";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { formatDate, formatLocale, formatNumber, formatTimeAgo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { updateCustomerAvatar } from "@/lib/storage";
import { formatPhoneDisplayValue } from "@/shared/phone";
import { avatarFallback, NotRecorded, AddressFacts } from "@/components/ui/record";
import { Figure } from "@/components/ui/figure";

const CustomerDetailPage = () => {
  const { formatAmount } = useOrganizationCurrency();
  const navigate = useNavigate();
  const { customerId } = useParams();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const parsedCustomerId = customerId?.trim() ?? "";
  const hasValidCustomerId = parsedCustomerId.length > 0;

  const { data: customer, isPending: customerInitialLoading } = useCustomer(parsedCustomerId, {
    enabled: hasValidCustomerId,
  });
  const { data: salesData, isPending: customerSalesInitialLoading } = useCustomerSales(parsedCustomerId, {
    enabled: hasValidCustomerId,
  });
  const sales = useMemo(() => salesData ?? [], [salesData]);
  const isLoading =
    hasValidCustomerId &&
    (customerInitialLoading || customerSalesInitialLoading);
  const hasResolvedCustomerDetail = customer !== undefined && salesData !== undefined;
  const locale = formatLocale(); // memo key: formats changed

  useEffect(() => {
    document.title = customer
      ? `kleaf - ${customerLabel(customer)}`
      : `kleaf - ${t("Customers")}`;
  }, [customer]);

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

  const breadcrumb = (
    <Breadcrumbs
      items={[
        { label: t("Customers"), to: "/operations/customers" },
        ...(customer ? [{ label: customerLabel(customer) }] : []),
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
          <PencilIcon />
          {t("Edit customer")}
        </Button>
      </>
    ) : null,
  );

  const notFound = (

    <ZeroState
      icon={<FileMagnifyingGlassIcon />}
      title={t("No customer found")}
      description={t("This customer record could not be located.")}
      action={
      <Button onClick={() => navigate("/operations/customers")}>
        <ArrowLeftIcon />
        {t("Back to customers")}
      </Button>
      }
    />
  );

  if (!hasValidCustomerId) {
    return (
      <ServicePageShell
        title={t("Customers")}
        breadcrumbs={breadcrumb}
      >
        {notFound}
      </ServicePageShell>
    );
  }

  const consentBadge = customer ? (
    <Badge tone={customer.marketing_consent ? "info" : "neutral"} icon={null}>
      {customer.marketing_consent ? t("Granted") : t("Not granted")}
    </Badge>
  ) : null;

  return (
    <>
      <ServicePageShell
        breadcrumbs={breadcrumb}
        media={
          customer ? (
            <RecordPhoto
              kind="customer"
              id={customer.id}
              name={customerLabel(customer)}
              imageUrl={customer.avatar_url}
              fallback={avatarFallback(customerLabel(customer), customer.customer_type === "business" ? CUSTOMER_TYPE.icon("business") : null)}
              save={(image) => updateCustomerAvatar(customer.id, image)}
            />
          ) : undefined
        }
        title={customer ? customerLabel(customer) : t("Customers")}
        badge={customer ? <CustomerSegmentBadge segment={customer.customer_segment} /> : undefined}
        description={
          customer ? (
            <DetailFacts
              items={[
                { label: t("Code"), value: <Figure>{customer.id}</Figure> },
                ...(customer ? [{ label: t("Type"), value: CUSTOMER_TYPE.label(customer.customer_type) }] : []),
                // A business is titled by its company: the person behind it is a fact.
                ...(customer.customer_type === "business" && customerSubLabel(customer)
                  ? [{ label: t("Contact name"), value: customerSubLabel(customer) }]
                  : []),
                ...(customer.notes ? [{ label: t("Notes"), value: customer.notes }] : []),
              ]}
            />
          ) : undefined
        }
        state={isLoading ? "loading" : "ready"}
        metrics={
          customer ? (
            <div className="kleaf-metric-grid">
              <MetricTile
                title={t("Total Spent")}
                value={formatAmount(customer.total_purchases)}
                icon={ShoppingCartIcon}
                onSelect={() => setHistoryOpen(true)}
              />
              <MetricTile
                title={t("Avg. Purchase")}
                value={formatAmount(customer.average_purchase_value)}
                hint={t("{{count}} purchases").replace("{{count}}", formatNumber(sales.length))}
                icon={SparkleIcon}
                onSelect={() => setHistoryOpen(true)}
              />
              <MetricTile
                variant="status"
                title={t("Customer since")}
                value={formatCustomerDate(customer.customer_since)}
                hint={customer.customer_since ? formatTimeAgo(customer.customer_since) : undefined}
                icon={CalendarBlankIcon}
              />
              <MetricTile
                variant="status"
                title={t("Last Purchase")}
                value={formatCustomerDate(customer.last_purchase_date)}
                hint={customer.last_purchase_date ? formatTimeAgo(customer.last_purchase_date) : undefined}
                icon={ShoppingCartIcon}
                onSelect={() => setHistoryOpen(true)}
              />
            </div>
          ) : undefined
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
                        <ShoppingCartIcon />
                        {t("Purchase History")}
                      </Button>
                    }
                    average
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
                        icon={<StaticModuleIcon module="sales" />}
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
            <section className="kleaf-detail-grid">
              <Card>
                <CardHeader>
                  <CardTitle>{t("Business details")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FactList
                    items={[
                      { label: t("Company"), value: customer.company_name || t("Independent account") },
                      { label: t("Tax ID"), value: customer.tax_id || <NotRecorded /> },
                      { label: t("Tax Office"), value: customer.tax_office || <NotRecorded /> },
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
                            <span className="min-w-0 [overflow-wrap:anywhere]">{customer.email || <NotRecorded />}</span>
                            {customer.preferred_contact_method === "email" ? consentBadge : null}
                          </>
                        ),
                      },
                      {
                        label: t("Phone"),
                        value: (
                          <>
                            <span>{customer.phone ? formatPhoneDisplayValue(customer.phone) || customer.phone : <NotRecorded />}</span>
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
                <CardContent>
                  <AddressFacts address={customer.address} city={customer.city} postalCode={customer.postal_code} country={customer.country} />
                </CardContent>
              </Card>
            </section>
          </div>
        ) : hasResolvedCustomerDetail ? (
          notFound
        ) : null}
      </ServicePageShell>

      {customer ? (
        <CustomerDialog
          open={dialogOpen}
          onClose={handleCloseDialog}
          customer={customer}
        />
      ) : null}

      <PurchaseHistoryDialog customer={historyOpen ? customer ?? null : null} onClose={() => setHistoryOpen(false)} />
    </>
  );
};

export default CustomerDetailPage;
