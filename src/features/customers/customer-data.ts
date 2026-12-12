import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

const NO_ARGS = {};

/**
 * THE customer read model: every page and picker reads customers through
 * these, so each one gets every field (price list, credit limit, tax group,
 * version) and an edit started from any of them saves the same way.
 */
export function useCustomers(options: { enabled?: boolean } = {}) {
  return useRpcQuery(api.customers.listCustomers, NO_ARGS, options);
}

/** One customer; `null` once the server says there is none. */
export function useCustomer(id: string, options: { enabled?: boolean } = {}) {
  return useRpcQuery(api.customers.getCustomer, { id }, options);
}

/** A customer's sales, newest first (the service filters and orders): the one list the detail page and Purchase History both count. */
export function useCustomerSales(customerId: string, options: { enabled?: boolean } = {}) {
  return useRpcQuery(api.customerSales.listCustomerSales, { customerId }, options);
}
