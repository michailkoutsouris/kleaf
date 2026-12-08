import type { ComponentType } from "react";

import type { StatusOption } from "@/components/ui/status-select";
import type { Tone } from "@/components/ui/tone";
import { t } from "@/lib/i18n";

/** One enum value's words: its label key (passed through t()) and its badge tone. */
export interface VocabularyEntry {
  label: string;
  tone?: Tone;
  /** An icon shown before the label in selects, filters and cells. */
  icon?: ComponentType<{ className?: string }>;
}

export type VocabularyOption<T extends string> = StatusOption<T> & Pick<VocabularyEntry, "icon">;

export interface Vocabulary<T extends string> {
  /** Every value, in the order lists show them. */
  values: readonly T[];
  /** The translated label; an unknown value reads as itself, "" for none. */
  label: (value: string | null | undefined) => string;
  /** The badge tone; undefined for an unknown value. */
  tone: (value: string | null | undefined) => Tone | undefined;
  /** The icon; undefined for an unknown value or an entry without one. */
  icon: (value: string | null | undefined) => VocabularyEntry["icon"];
  /** Translated options in order, for a Select, a StatusSelect or a faceted filter; `disabled` ones show but can't be picked. */
  options: (disabled?: readonly T[]) => VocabularyOption<T>[];
}

/**
 * THE place an enum's words live: values, label keys, tones and order, once.
 * Selects, filters and badges all read from it, so they can't drift apart.
 */
export function defineVocabulary<T extends string>(entries: Record<T, VocabularyEntry>): Vocabulary<T> {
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
    icon: (value) => entryOf(value)?.icon,
    options: (disabled = []) =>
      values.map((value) => ({
        value,
        label: t(entries[value].label),
        tone: entries[value].tone,
        icon: entries[value].icon,
        disabled: disabled.includes(value),
      })),
  };
}
