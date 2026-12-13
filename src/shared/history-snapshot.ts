// A History entry's before/after snapshot keys each field by its business-file
// column: drizzle's snake_case of the field name (service/src/local/activity.ts
// toSnakeRow). Reads of a snapshot field go through here, so the window and the
// service name a column the same way; service/tests/history-snapshot.test.ts
// checks this matches drizzle's rule for every column.

/** The snapshot key of a camelCase record field, e.g. paidAmount -> paid_amount. */
export const snapshotColumn = (field: string): string =>
  (field.match(/[\da-z]+|[A-Z]+(?![a-z])|[A-Z][\da-z]+/g) ?? []).map((word) => word.toLowerCase()).join("_");

/** A record field's value in a History snapshot. */
export const snapshotValue = (snapshot: Record<string, unknown> | null | undefined, field: string): unknown =>
  snapshot?.[snapshotColumn(field)];
