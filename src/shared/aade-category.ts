// AADE category-code → item-type classifier (frontend mirror of
// `convex/lib/naceSectors.ts inferItemTypeByCategoryCode`).
//
// The canonical server-side `normalizeItemType` overrides any user-supplied
// `itemType` whenever the category code maps to a NACE division in
// SERVICE_DIVISION_RANGES. This module exposes the same policy to the UI so
// the catalog manual-template form can surface the inferred type immediately
// and avoid the silent mismatch the user previously saw (pick "Product" in
// the dropdown, item saves as "service" because category 9999 / 5510 maps to
// service via the NACE division).
//
// The two ranges (frontend + Convex) MUST stay in lock-step. Both are
// trivially small and rarely change.

import type { ProductServiceItemType } from "@/lib/storage";

const SERVICE_DIVISION_RANGES: ReadonlyArray<readonly [number, number]> = [
  [49, 53],
  [55, 56],
  [58, 66],
  [68, 75],
  [77, 82],
  [84, 85],
  [86, 88],
  [90, 96],
  [97, 99],
];

function getDivisionFromCategoryCode(categoryCode: string | undefined) {
  if (!categoryCode) return null;
  const normalized = String(categoryCode).slice(0, 2);
  const division = parseInt(normalized, 10);
  return Number.isNaN(division) ? null : division;
}

/**
 * Returns the inferred item type for an AADE category code, or `null` when
 * the code is empty / non-numeric (in which case the user's selection wins).
 */
export function inferItemTypeFromAadeCategoryCode(
  categoryCode: string | undefined,
): ProductServiceItemType | null {
  const division = getDivisionFromCategoryCode(categoryCode);
  if (division === null) {
    return null;
  }
  const isService = SERVICE_DIVISION_RANGES.some(
    ([start, end]) => division >= start && division <= end,
  );
  return isService ? "service" : "product";
}
