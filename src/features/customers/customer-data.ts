import { useMemo } from "react";

import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { Customer } from "./customers-storage";
import type { CustomerSaleRecord } from "@/features/sales/sales-storage";

const NO_ARGS = {};

/**
 * THE customer read model: every page and picker reads customers through
 * these, so each one gets every field (price list, credit limit, tax group,
 * version) and an edit started from any of them saves the same way.
 */
export function useCustomers(options: { enabled?: boolean } = {}) {
  return useRpcQuery<Customer[]>(api.customers.listCustomers, NO_ARGS, options);
}

/** One customer; `null` once the server says there is none. */
export function useCustomer(id: string, options: { enabled?: boolean } = {}) {
  return useRpcQuery<Customer | null>(api.customers.getCustomer, { id }, options);
}

/** A customer's sales, newest first: the one list the detail page and Purchase History both count. */
export function useCustomerSales(customerId: string, options: { enabled?: boolean } = {}) {
  const query = useRpcQuery<CustomerSaleRecord[]>(api.customerSales.listCustomerSales, NO_ARGS, options);
  const data = useMemo(
    () =>
      query.data
        ?.filter((sale) => sale.customerId === customerId)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [customerId, query.data],
  );
  return { ...query, data };
}
