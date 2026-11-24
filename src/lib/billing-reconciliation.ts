export const BILLING_CHECKOUT_SUCCESS_QUERY = "checkout";
export const BILLING_CHECKOUT_SUCCESS_VALUE = "success";
export const BILLING_RECONCILIATION_ATTEMPTS = 12;
export const BILLING_RECONCILIATION_DELAY_MS = 1_500;

export function hasSuccessfulBillingCheckout(search: string): boolean {
  return (
    new URLSearchParams(search).get(BILLING_CHECKOUT_SUCCESS_QUERY) ===
    BILLING_CHECKOUT_SUCCESS_VALUE
  );
}

type BillingReconciliationOptions = {
  attempts?: number;
  delayMs?: number;
  isCancelled?: () => boolean;
  sleep?: (delayMs: number) => Promise<void>;
};

const wait = (delayMs: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, delayMs));

/**
 * Polar confirms payment before its webhook necessarily reaches our Worker.
 * Refresh repeatedly for the small confirmation window instead of leaving a
 * successful checkout showing the React Query snapshot from before payment.
 */
export async function reconcileBillingCheckout(
  refresh: () => Promise<unknown>,
  options: BillingReconciliationOptions = {},
): Promise<void> {
  const attempts = options.attempts ?? BILLING_RECONCILIATION_ATTEMPTS;
  const delayMs = options.delayMs ?? BILLING_RECONCILIATION_DELAY_MS;
  const sleep = options.sleep ?? wait;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (options.isCancelled?.()) return;
    await refresh();
    if (attempt < attempts - 1 && !options.isCancelled?.()) {
      await sleep(delayMs);
    }
  }
}
