type CustomerSegment = "new" | "regular" | "vip" | "inactive";

export const CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD = 5;
export const CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD = 1000;

export function deriveCustomerSegment(
  totalPurchases: number,
  totalVisits: number,
): Exclude<CustomerSegment, "inactive"> {
  if (totalVisits <= 0) {
    return "new";
  }

  if (totalPurchases > CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD) {
    return "vip";
  }

  if (totalVisits >= CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD) {
    return "regular";
  }

  return "new";
}
