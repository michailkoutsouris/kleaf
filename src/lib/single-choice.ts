/**
 * A list where one row at most carries a flag: a supplier's primary contact,
 * an item's preferred supplier. These return new rows and leave the old ones
 * untouched, so React state never changes in place.
 */

/** Gives `flag` to the row at `index` and takes it from every other row. */
export function chooseOnly<T>(rows: T[], index: number, flag: keyof T): T[] {
  return rows.map((row, i) => ({ ...row, [flag]: i === index }));
}

/** Drops the row at `index`; when it held `flag`, the first remaining row takes it. */
export function removeKeepingChoice<T>(rows: T[], index: number, flag: keyof T): T[] {
  const rest = rows.filter((_, i) => i !== index);
  if (!rows[index]?.[flag] || rest.length === 0) return rest;
  return chooseOnly(rest, 0, flag);
}
