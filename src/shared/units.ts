// The unit codes items, catalog entries and document lines store. The window
// labels them (lib/unit-options.ts) and documents word them in the document's
// language (document-wording.ts `units`); a unit the owner typed that is not a
// code is kept and shown as typed.

/** What an inventory item is counted in. */
export const INVENTORY_UNITS = ["pcs", "kg", "g", "l", "ml", "m", "cm", "box", "pack", "set"] as const;

/** What a catalog entry or a document line can also be sold by; "vehicle" is a vehicle sale's line. */
export const CATALOG_UNITS = [...INVENTORY_UNITS, "hour", "day", "night", "service", "session", "guest", "vehicle"] as const;

export type UnitCode = (typeof CATALOG_UNITS)[number];

/** The unit an item, a catalog entry or a document line takes when none is given. */
export const DEFAULT_UNIT = "pcs" satisfies UnitCode;

/** The other spellings a code is read from: older files stored worded, often Greek, labels. */
export const UNIT_ALIASES: Record<UnitCode, readonly string[]> = {
  pcs: ["piece", "pieces", "τεμ", "τεμάχιο", "τεμάχια"],
  kg: ["kgs", "kilogram", "kilograms", "κιλο", "κιλά"],
  g: ["gr", "gram", "grams", "γραμ", "γραμμάρια"],
  l: ["lt", "liter", "liters", "λίτρο", "λίτρα"],
  ml: ["milliliter", "milliliters", "χιλ", "χιλιοστόλιτρα"],
  m: ["meter", "meters", "μέτρο", "μέτρα"],
  cm: ["centimeter", "centimeters", "εκατοστό", "εκατοστά"],
  box: ["boxes", "κουτί", "κουτιά"],
  pack: ["packs", "πακέτο", "πακέτα"],
  set: ["sets", "σετ"],
  hour: ["hours", "ώρα", "ώρες"],
  day: ["days", "ημέρα", "ημέρες"],
  night: ["nights", "διανυκτ", "διανυκτέρευση", "διανυκτερεύσεις"],
  service: ["services", "υπηρ", "υπηρεσία", "υπηρεσίες"],
  session: ["sessions", "συνεδρία", "συνεδρίες"],
  guest: ["guests", "άτομο", "άτομα", "επισκέπτης", "επισκέπτες"],
  vehicle: ["vehicles", "όχημα", "οχήματα"],
};

const token = (value: string) => value.trim().toLowerCase().replace(/\./g, "");

/** The code `value` names among `codes` (by code or alias, case and dots ignored), or null. */
export function findUnit<C extends UnitCode = UnitCode>(value: string | null | undefined, codes: readonly C[] = CATALOG_UNITS as readonly UnitCode[] as readonly C[]): C | null {
  const wanted = value ? token(value) : "";
  if (!wanted) return null;
  return codes.find((code) => code === wanted || UNIT_ALIASES[code].some((alias) => token(alias) === wanted)) ?? null;
}
