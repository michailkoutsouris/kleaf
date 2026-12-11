// Selling a listed vehicle invoices it: the buyer, the price, the day and the
// sale's tax group, asked inside the one invoicing flow (InvoiceDraftDialog).
import { useId, useState } from "react";

import { useCustomerPicker } from "@/features/customers/customer-picker";
import InvoiceDraftDialog from "@/features/invoicing/InvoiceDraftDialog";
import { TaxGroupSelect } from "@/features/settings/TaxGroupSelect";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldLabel, FieldRow, FieldSection, useFormFill } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import { createVehicleSaleInvoice } from "@/features/invoicing/invoices-storage";
import type { Customer } from "@/features/customers/customers-storage";
import { vehicleSalesListingMarkSoldSchema } from "@/lib/validation";
import { useFormErrors } from "@/hooks/use-form-errors";
import type { VehicleSalesListingRecord } from "./vehicles-storage";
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
  const form = useFormErrors<"soldToCustomerId">();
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
      form.clear("soldToCustomerId");
    },
    records: customers,
  });

  useFormFill(open, [listing], () => {
    setCustomerId("");
    form.reset();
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
      fields={form.fields}
      quickAdd={[customer.quickAdd]}
      onConfirm={async (values) => {
        if (!listing) return null;
        const data = form.check(vehicleSalesListingMarkSoldSchema, {
          soldToCustomerId: customerId,
          soldPrice: Number(soldPrice),
          soldAt,
          taxGroupId: taxGroupId || null,
        });
        if (!data) return null;
        return createVehicleSaleInvoice(listing.publicId, { ...values, ...data, taxGroupId: data.taxGroupId ?? null });
      }}
    >
      <FieldSection title={t("Sale")}>
        <FieldRow>
          <EntityPicker
            {...customer.picker}
            id={`${uid}-mark-sold-customer`}
            name="soldToCustomerId"
            label={t("Sold To")}
            required
            error={form.errors.soldToCustomerId}
          />
          <Field>
            <FieldLabel htmlFor={`${uid}-mark-sold-price`} required>
              {t("Sold Price")}
            </FieldLabel>
            <MoneyInput
              id={`${uid}-mark-sold-price`}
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
              inheritLabel={labelValue(
                t("Automatic"),
                groupLabel(customer.records.find((c) => c.id === customerId)?.taxGroupId || taxSettings.defaultTaxGroup || null),
              )}
            />
          </Field>
        </FieldRow>
      </FieldSection>
    </InvoiceDraftDialog>
  );
};

export default MarkSoldDialog;
