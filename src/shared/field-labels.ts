// One label per stored field that several surfaces show (its dialog field, its
// table column, a detail fact, its import column), so a field reads the same
// wherever it appears. The values are translation keys: the window passes them
// to t().
export const FIELD_LABELS = {
  /** An inventory item's costPrice, a supplier link's cost, a purchase order line's unit cost. */
  unitCost: "Unit cost",
  /** An inventory item's sellingPrice and a catalog item's defaultPrice. */
  sellingPrice: "Selling price",
  /** A purchase order line's quantity. */
  quantity: "Quantity",
  /** A vehicle's licensePlate. */
  licensePlate: "License plate",
} as const;
