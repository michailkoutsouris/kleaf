import { Fragment, type ReactNode } from "react";

import { labelValue } from "@/lib/i18n";

// Stand-ins the worded pair is split around; no label or value holds them.
const LABEL = "\u0001";
const VALUE = "\u0002";
const SLOTS = new RegExp(`(${LABEL}|${VALUE})`);

/** `labelValue` for a label or a value that is an element (a Figure, a bold label): the language's wording around both. */
export function LabelValue({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <>
      {labelValue(LABEL, VALUE)
        .split(SLOTS)
        .map((part, index) => (
          <Fragment key={index}>{part === LABEL ? label : part === VALUE ? children : part}</Fragment>
        ))}
    </>
  );
}
