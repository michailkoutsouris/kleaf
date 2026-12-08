import { useMemo } from "react";

import CustomerDialog from "@/components/customers/CustomerDialog";
import { useAddedRecords, type DomainPicker } from "@/components/ui/entity-picker";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import type { Customer } from "@/lib/storage";
import { useCustomers } from "@/components/customers/customer-data";
import { customerLabel, customerSubLabel } from "@/components/customers/customer-ui";

interface CustomerPickerArgs {
  value: string;
  /** Gets the picked id ("" for none) and its record. */
  onChange: (id: string, record?: Customer) => void;
  /** The customers to list; left out, the picker reads them itself. */
  records?: Customer[];
}

/** THE customer picker: every dialog that picks a customer lists, searches and quick-adds them alike. */
export function useCustomerPicker({ value, onChange, records }: CustomerPickerArgs): DomainPicker<Customer> {
  const { data } = useCustomers({ enabled: records === undefined });
  const [all, add] = useAddedRecords(records ?? data, (customer) => customer.id);
  const options = useMemo(
    () =>
      all.map((customer) => ({
        value: customer.id,
        label: customerLabel(customer),
        description: [customerSubLabel(customer), customer.phone, customer.email].filter(Boolean).join(" · "),
        keywords: [customer.full_name, customer.company_name, customer.phone, customer.email, customer.tax_id].filter((entry): entry is string => Boolean(entry)),
      })),
    [all],
  );
  return {
    records: all,
    picker: {
      options,
      value,
      onChange: (id) => onChange(id, all.find((customer) => customer.id === id)),
      placeholder: t("Pick a customer"),
      searchPlaceholder: t("Search customers"),
      emptyLabel: t("No customers found"),
    },
    quickAdd: {
      id: "customer",
      label: t("New customer"),
      icon: OPERATION_MODULE_ICONS.customers,
      render: ({ close }) => (
        <CustomerDialog
          open
          onClose={close}
          onSaved={(created) => {
            if (!created) return;
            add(created);
            onChange(created.id, created);
          }}
        />
      ),
    },
  };
}
