// The window says what still uses a record (a refused delete, a refused undo)
// with t(label): the labels are dynamic, so i18n.test can't see them; this does.
import { describe, expect, it } from "vitest";

import { translationTable } from "../../src/lib/translations";
import { ENTITY_REGISTRY } from "../src/local/activity";

const labels = [
  ...new Set(
    Object.values(ENTITY_REGISTRY).flatMap((entity) => [
      ...entity.blockRefs.flatMap((ref) => (ref.label ? [ref.label] : [])),
      ...(entity.selfBlock ? [entity.selfBlock.label] : []),
      ...(entity.deleteBlockers ?? []).map((rule) => rule.label),
    ]),
  ),
];

describe("blocker labels", () => {
  it("are worded in every language", () => {
    expect(labels.length).toBeGreaterThan(0);
    const missing = Object.entries(translationTable).flatMap(([lang, table]) =>
      labels.filter((label) => !(label in table)).map((label) => `${lang}: ${label}`),
    );
    expect(missing).toEqual([]);
  });
});
