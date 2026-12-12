// Every business-file column that holds a customer reference blocks undoing
// that customer's creation, so a new referrer can't be forgotten.
import { getTableConfig, SQLiteTable, type AnySQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";

import { ENTITY_REGISTRY } from "../src/local/activity";
import * as schema from "../src/local/schema";

const snake = (k: string) => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

describe("customer reverse-of-create blockers", () => {
  it("names every customer reference column in the business file", () => {
    const refs = (Object.values(schema) as unknown[])
      .filter((t): t is AnySQLiteTable => t instanceof SQLiteTable)
      .flatMap((t) => {
        const { name, columns } = getTableConfig(t);
        return columns
          .map((c) => snake(c.name))
          .filter((c) => /(^|_)customer(_public)?_id$/.test(c))
          .map((column) => `${name}.${column}`);
      });
    const customer = ENTITY_REGISTRY.customer!;
    const blockers = customer.blockRefs.map((r) => `${r.table}.${r.column}`);

    expect(refs).toContain("quotes.customer_public_id");
    expect(blockers.slice().sort()).toEqual(expect.arrayContaining(refs));
    // and no blocker names a table or column the business file doesn't have
    const tables = new Map(
      (Object.values(schema) as unknown[])
        .filter((t): t is AnySQLiteTable => t instanceof SQLiteTable)
        .map((t) => {
          const { name, columns } = getTableConfig(t);
          return [name, new Set(columns.map((c) => snake(c.name)))] as const;
        }),
    );
    for (const { table, column } of customer.blockRefs) {
      expect(tables.get(table)?.has(column), `${table}.${column}`).toBe(true);
    }
  });
});
