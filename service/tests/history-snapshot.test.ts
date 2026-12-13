// The window reads History snapshot fields through src/shared/history-snapshot.ts;
// the service writes them with drizzle's toSnakeCase. Both must name every
// business-file column the same way.
import { toSnakeCase } from "drizzle-orm/casing";
import { getTableConfig, SQLiteTable, type AnySQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";

import { snapshotColumn } from "../../src/shared/history-snapshot";
import * as schema from "../src/local/schema";

describe("History snapshot keys", () => {
  it("are named by the window as the service writes them, for every column", () => {
    const fields = (Object.values(schema) as unknown[])
      .filter((table): table is AnySQLiteTable => table instanceof SQLiteTable)
      .flatMap((table) => getTableConfig(table).columns.map((column) => column.name));
    expect(fields).toContain("paidAmount");
    for (const field of fields) expect(snapshotColumn(field), field).toBe(toSnakeCase(field));
  });
});
