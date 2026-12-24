import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { CalendarBlankIcon, ClipboardTextIcon, ShoppingCartIcon, SparkleIcon } from "@/components/ui/phosphor-icons";

import { FilesSection } from "@/components/files/RecordFiles";
import { RecordDetailShell } from "@/components/RecordDetailShell";
import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
import CustomerDialog from "./CustomerDialog";
import PurchaseHistoryDialog from "@/features/sales/PurchaseHistoryDialog";
import { StatementDialog } from "@/features/sales/StatementDialog";
import { useCustomer, useCustomerSales } from "./customer-data";
import {
  CustomerSegmentBadge,
  CUSTOMER_TYPE,
} from "./customer-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricTile } from "@/components/ui/metric-tile";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { DetailFacts, FactList } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { CHART_DAY, formatDate, formatTimeAgo, RECORD_DATE, useDisplayMemo } from "@/lib/formats";
import { dayTotals } from "@/lib/metric-series";
import { inCurrency } from "@/shared/balances";
import { salesByDay } from "@/shared/sale-returns";
import { taxIdLabel } from "@/lib/tax-id-warning";
import { t } from "@/lib/i18n";
import { updateCustomerAvatar } from "./customers-storage";
import { AddressCard, ContactCard, NotRecorded } from "@/components/ui/record";
import { Figure } from "@/components/ui/figure";
import { customerDisplayName, customerOtherName } from "@/shared/customer-name";
import { NotesPageSection } from "@/components/ui/section-header";

const CustomerDetailPage = () => {
  const { formatAmount, currencyCode } = useBusinessCurrency();
  const { id: customerId } = useParams();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [statementOpen, setStatementOpen] = useState(false);

  const parsedCustomerId = customerId?.trim() ?? "";
  const hasValidCustomerId = parsedCustomerId.length > 0;

  const customerRead = useCustomer(parsedCustomerId, { enabled: hasValidCustomerId });
  const salesRead = useCustomerSales(parsedCustomerId, { enabled: hasValidCustomerId });
  const { data: customer } = customerRead;
  const { data: salesData } = salesRead;
  const sales = useMemo(() => salesData ?? [], [salesData]);
  const hasResolvedCustomerDetail = customer !== undefined && salesData !== undefined;

  const { timeZone } = useBusiness();
  // Revenue chart plots sales in the business currency so different currencies are never added together.
  const chartData = useDisplayMemo(
    () =>
      dayTotals(salesByDay(inCurrency(sales, currencyCode, currencyCode)), (row) => row.date, { timeZone, value: (row) => row.amount }).map(({ day, total }) => ({
        label: formatDate(day, CHART_DAY),
        revenue: total,
      })),
    [sales, timeZone, currencyCode],
  );

  const displayName = customer ? customerDisplayName(customer) : undefined;
  const consentBadge = customer ? (
    <Badge tone={customer.marketingConsent ? "info" : "neutral"} icon={null}>
      {customer.marketingConsent ? t("Granted") : t("Not granted")}
    </Badge>
  ) : null;

  return (
    <>
      <RecordDetailShell
        module="customers"
        kind="customer"
        hasId={hasValidCustomerId}
        found={Boolean(customer)}
        resolved={hasResolvedCustomerDetail}
        recordTitle={displayName}
        onEdit={() => setDialogOpen(true)}
        media={
          customer
            ? {
                id: customer.id,
                name: displayName!,
                imageUrl: customer.avatarUrl,
                icon: customer.customerType === "business" ? CUSTOMER_TYPE.icon("business") : null,
                save: (image) => updateCustomerAvatar(customer.id, customer.version, image),
              }
            : undefined
        }
        badge={customer ? <CustomerSegmentBadge segment={customer.customerSegment} /> : undefined}
        description={
          customer ? (
            <DetailFacts
              items={[
                { label: t("Code"), value: <Figure>{customer.id}</Figure> },
                { label: t("Type"), value: CUSTOMER_TYPE.label(customer.customerType) },
                // A business is titled by its company: the person behind it is a fact.
                ...(customer.customerType === "business" && customerOtherName(customer)
                  ? [{ label: t("Contact name"), value: customerOtherName(customer) }]
                  : []),
              ]}
            />
          ) : undefined
        }
        reads={[customerRead, salesRead]}
        metrics={
          customer ? (
            <div className="kleaf-metric-grid">
              <MetricTile
                title={t("Total spent")}
                value={formatAmount(customer.totalPurchases)}
                icon={ShoppingCartIcon}
                onSelect={() => setHistoryOpen(true)}
              />
              <MetricTile
                title={t("Avg. purchase")}
                value={formatAmount(customer.averagePurchaseValue)}
                hint={t("{{count}} purchases", { count: sales.length })}
                icon={SparkleIcon}
                onSelect={() => setHistoryOpen(true)}
              />
              <MetricTile
                variant="status"
                title={t("Customer since")}
                value={formatDate(customer.customerSince, RECORD_DATE)}
                hint={customer.customerSince ? formatTimeAgo(customer.customerSince) : undefined}
                icon={CalendarBlankIcon}
              />
              <MetricTile
                variant="status"
                title={t("Last purchase")}
                value={formatDate(customer.lastPurchaseDate, RECORD_DATE)}
                hint={customer.lastPurchaseDate ? formatTimeAgo(customer.lastPurchaseDate) : undefined}
                icon={ShoppingCartIcon}
                onSelect={() => setHistoryOpen(true)}
              />
            </div>
          ) : undefined
        }
      >
        {customer ? (
          <>
            <section>
              <Card className="min-w-0">
                {chartData.length > 0 ? (
                  <ValueLineBarChart
                    title={t("Customer sales")}
                    description={t("Revenue per transaction date")}
                    headerAction={
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => setStatementOpen(true)}>
                          <ClipboardTextIcon />
                          {t("Statement")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setHistoryOpen(true)}
                        >
                          <ShoppingCartIcon />
                          {t("Purchase history")}
                        </Button>
                      </div>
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

            <section className="kleaf-detail-grid">
              <Card>
                <CardHeader>
                  <CardTitle>{t("Business details")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FactList
                    items={[
                      { label: t("Company"), value: customer.companyName || t("Independent account") },
                      { label: taxIdLabel(customer.country), value: customer.taxId || <NotRecorded /> },
                      { label: t("Tax office"), value: customer.taxOffice || <NotRecorded /> },
                    ]}
                  />
                </CardContent>
              </Card>

              {/* The marketing-consent badge sits on the preferred contact method. */}
              <ContactCard
                email={customer.email}
                phone={customer.phone}
                emailExtra={customer.preferredContactMethod === "email" ? consentBadge : null}
                phoneExtra={customer.preferredContactMethod === "phone" ? consentBadge : null}
                extra={[
                  {
                    label: t("Customer since"),
                    value: customer.customerSince ? formatDate(customer.customerSince, RECORD_DATE) : <NotRecorded />,
                  },
                ]}
              />

              {/* The address as text: no map, no outside request. */}
              <AddressCard
                address={customer.address}
                city={customer.city}
                postalCode={customer.postalCode}
                region={customer.region}
                country={customer.country}
              />
            </section>

            <FilesSection recordId={customer.id} />

            <NotesPageSection notes={customer.notes} />
          </>
        ) : null}
      </RecordDetailShell>

      {customer ? (
        <CustomerDialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          customer={customer}
        />
      ) : null}

      <PurchaseHistoryDialog customer={historyOpen ? customer ?? null : null} onClose={() => setHistoryOpen(false)} />
      {customer && statementOpen ? <StatementDialog customer={{ id: customer.id, name: customerDisplayName(customer) }} onClose={() => setStatementOpen(false)} /> : null}
    </>
  );
};

export default CustomerDetailPage;
