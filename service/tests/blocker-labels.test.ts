// Labels the service sends as English keys for the window to word with t():
// what still uses a record (a refused delete, a refused undo), the report
// builder's catalog and the calendar's event kinds. They are dynamic, so
// i18n.test can't see them; this does.
import { describe, expect, it } from "vitest";

import { translationTable } from "../../src/lib/translations";
import { ENTITY_REGISTRY } from "../src/local/activity";
import { CALENDAR_EVENT_LABELS } from "../src/routes/calendar";
import { reportCatalog } from "../src/routes/reports";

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

const reportLabels = [
  ...new Set(
    reportCatalog().sources.flatMap((source) => [
      source.label,
      ...source.metrics.map((metric) => metric.label),
      ...source.dimensions.map((dimension) => dimension.label),
    ]),
  ),
];

describe.each([
  ["report catalog", reportLabels],
  ["calendar event", [...CALENDAR_EVENT_LABELS]],
])("%s labels", (_, keys) => {
  it("are worded in every language", () => {
    expect(keys.length).toBeGreaterThan(0);
    const missing = Object.entries(translationTable).flatMap(([lang, table]) => keys.filter((key) => !(key in table)).map((key) => `${lang}: ${key}`));
    expect(missing).toEqual([]);
  });
});
