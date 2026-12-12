import { useMemo } from "react";

import CustomerDialog from "./CustomerDialog";
import { useAddedRecords, type DomainPicker } from "@/components/ui/entity-picker";
import { t } from "@/lib/i18n";
import { MODULES } from "@/lib/modules";
import type { Customer } from "./customers-storage";
import { useCustomers } from "./customer-data";
import { customerDisplayName, customerOtherName } from "@/shared/customer-name";
import { pickerWording } from "@/lib/record-wording";
import { SEARCH_FIELDS } from "@/shared/search";

interface CustomerPickerArgs {
  value: string;
  /** Gets the picked id ("" for none) and its record. */
  onChange: (id: string, record?: Customer) => void;
}

/** THE customer picker: every dialog that picks a customer lists, searches and quick-adds them alike. */
export function useCustomerPicker({ value, onChange }: CustomerPickerArgs): DomainPicker<Customer> {
  const { data } = useCustomers();
  const [all, add] = useAddedRecords(data, (customer) => customer.id);
  const options = useMemo(
    () =>
      all.map((customer) => ({
        value: customer.id,
        label: customerDisplayName(customer),
        description: [customerOtherName(customer), customer.phone, customer.email].filter(Boolean).join(" · "),
        keywords: SEARCH_FIELDS.customer(customer).filter((entry): entry is string => Boolean(entry)),
      })),
    [all],
  );
  return {
    records: all,
    picker: {
      options,
      value,
      onChange: (id) => onChange(id, all.find((customer) => customer.id === id)),
      ...pickerWording("customer", all.length > 0),
    },
    quickAdd: {
      id: "customer",
      label: t("New customer"),
      icon: MODULES.customers.icon,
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
