import type { ComponentType } from "react";

import type { StatusOption } from "@/components/ui/status-select";
import { t } from "@/lib/i18n";
import type { EnumEntry, Tone } from "@/shared/vocabulary";
import { ACTIVE_STATUSES, type ActiveStatus } from "@/shared/vocabularies";

/** An icon shown before a value's label in selects, filters and cells. */
type VocabularyIcon = ComponentType<{ className?: string }>;

type VocabularyOption<T extends string> = StatusOption<T> & { icon?: VocabularyIcon };

export interface Vocabulary<T extends string> {
  /** Every value, in the order lists show them. */
  values: readonly T[];
  /** The translated label; an unknown value reads as itself, "" for none. */
  label: (value: string | null | undefined) => string;
  /** The badge tone; undefined for an unknown value. */
  tone: (value: string | null | undefined) => Tone | undefined;
  /** The icon; undefined for an unknown value or a value without one. */
  icon: (value: string | null | undefined) => VocabularyIcon | undefined;
  /** Translated options in order, for a Select, a StatusSelect or a faceted filter; `disabled` ones show but can't be picked. */
  // A method, so a narrower vocabulary still reads as a Vocabulary<string> (method parameters are bivariant).
  options(disabled?: readonly T[]): VocabularyOption<T>[];
}

/**
 * An enum's words on screen: values, label keys, tones and order from its one
 * definition (src/shared/vocabularies.ts for the domain's enums), plus the
 * icons the window shows. Selects, filters and badges all read from it, so
 * they can't drift apart.
 */
export function defineVocabulary<T extends string>(
  entries: Readonly<Record<T, EnumEntry>>,
  icons: Partial<Record<T, VocabularyIcon>> = {},
): Vocabulary<T> {
  const values = Object.keys(entries) as T[];
  const entryOf = (value: string | null | undefined) =>
    value && Object.prototype.hasOwnProperty.call(entries, value) ? entries[value as T] : undefined;
  return {
    values,
    label: (value) => {
      const entry = entryOf(value);
      return entry ? t(entry.label) : (value ?? "");
    },
    tone: (value) => entryOf(value)?.tone,
    icon: (value) => (entryOf(value) ? icons[value as T] : undefined),
    options: (disabled = []) =>
      values.map((value) => ({
        value,
        label: t(entries[value].label),
        tone: entries[value].tone,
        icon: icons[value],
        disabled: disabled.includes(value),
      })),
  };
}

/** Shared Active / Inactive vocabulary for inventory items, catalog items, and appointment topics. */
export const ACTIVE_STATUS = defineVocabulary(ACTIVE_STATUSES.entries);

/** Turns a record's isActive boolean into its ACTIVE_STATUS value (missing means active). */
export const activeStatusOf = (active: boolean | null | undefined): ActiveStatus =>
  active === false ? "inactive" : "active";

/** How many rows carry each value: a breakdown tile's counts. Rows with no value are left out. */
export function countBy<Row, K extends string>(rows: readonly Row[], keyOf: (row: Row) => K | null | undefined): Partial<Record<K, number>> {
  const counts: Partial<Record<K, number>> = {};
  for (const row of rows) {
    const key = keyOf(row);
    if (key) counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
