// Selling a listed vehicle invoices it: the buyer, the price, the day and the
// sale's tax group, asked inside the one invoicing flow (InvoiceDraftDialog).
import { useId, useState } from "react";

import { useCustomerPicker } from "@/components/customers/customer-picker";
import InvoiceDraftDialog from "@/components/invoicing/InvoiceDraftDialog";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldLabel, FieldRow, FieldSection, useFieldRegistry, useFormFill } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { toast } from "@/lib/toast";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { createVehicleSaleInvoice } from "@/lib/invoices-storage";
import type { Customer } from "@/lib/customers-storage";
import { validateInput, vehicleSalesListingMarkSoldSchema } from "@/lib/validation";
import type { VehicleSalesListingRecord } from "@/lib/vehicles-storage";
import { SOURCE_PAYMENT_METHOD } from "@/shared/business-documents";

interface MarkSoldDialogProps {
  open: boolean;
  onClose: () => void;
  listing: VehicleSalesListingRecord | null;
  customers: Customer[];
}

const MarkSoldDialog = ({ open, onClose, listing, customers }: MarkSoldDialogProps) => {
  const { timeZone } = useBusiness();
  const uid = useId();
  const fields = useFieldRegistry();
  const { currencyCode } = useOrganizationCurrency();
  const [customerError, setCustomerError] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [soldPrice, setSoldPrice] = useState("");
  const [soldAt, setSoldAt] = useState(businessToday(timeZone));
  /** The sale's tax group, starting from the listing's; "" takes the buyer's, else the business default. */
  const [taxGroupId, setTaxGroupId] = useState("");
  const { settings: taxSettings, groupLabel } = useTaxSettings();

  const customer = useCustomerPicker({
    value: customerId,
    onChange: (id) => {
      setCustomerId(id);
      setCustomerError(false);
    },
    records: customers,
  });

  useFormFill(open, [listing], () => {
    setCustomerId("");
    setCustomerError(false);
    setSoldPrice(typeof listing?.askingPrice === "number" ? String(listing.askingPrice) : "");
    setSoldAt(businessToday(timeZone));
    setTaxGroupId(listing?.taxGroupId ?? "");
  });

  return (
    <InvoiceDraftDialog
      open={open}
      onClose={onClose}
      title={t("Mark as sold")}
      issueDate={soldAt}
      paymentMethod={SOURCE_PAYMENT_METHOD.vehicle_sale_listing}
      fields={fields}
      quickAdd={[customer.quickAdd]}
      onConfirm={async (values) => {
        if (!listing) return null;
        if (!customerId) {
          setCustomerError(true);
          fields.focus("mark-sold-customer");
          return null;
        }
        const validation = validateInput(vehicleSalesListingMarkSoldSchema, {
          soldToCustomerId: customerId,
          soldPrice: Number(soldPrice),
          soldAt,
          taxGroupId: taxGroupId || null,
        });
        if (!validation.success || !validation.data) {
          toast({ title: t("Couldn't save changes"), description: validation.error, variant: "destructive" });
          return null;
        }
        return createVehicleSaleInvoice(listing.publicId, { ...values, ...validation.data, taxGroupId: validation.data.taxGroupId ?? null });
      }}
    >
      <FieldSection title={t("Sale")}>
        <FieldRow>
          <EntityPicker
            {...customer.picker}
            id={`${uid}-mark-sold-customer`}
            name="mark-sold-customer"
            label={t("Sold To")}
            required
            error={customerError && t("Customer is required")}
          />
          <Field>
            <FieldLabel htmlFor={`${uid}-mark-sold-price`} required>
              {t("Sold Price")}
            </FieldLabel>
            <MoneyInput
              id={`${uid}-mark-sold-price`}
              currencyCode={currencyCode}
              min="0"
              step="0.01"
              value={soldPrice}
              onChange={(event) => setSoldPrice(event.target.value)}
            />
          </Field>
          <DatePickerField label={t("Sold On")} value={soldAt} onChange={setSoldAt} required placeholder={t("Pick a date")} />
          <Field>
            <FieldLabel htmlFor={`${uid}-mark-sold-tax-group`}>{t("Tax group")}</FieldLabel>
            <TaxGroupSelect
              id={`${uid}-mark-sold-tax-group`}
              value={taxGroupId}
              onChange={setTaxGroupId}
              inheritLabel={`${t("Automatic")}: ${groupLabel(
                customer.records.find((c) => c.id === customerId)?.taxGroupId || taxSettings.defaultTaxGroup || null,
              )}`}
            />
          </Field>
        </FieldRow>
      </FieldSection>
    </InvoiceDraftDialog>
  );
};

export default MarkSoldDialog;
