// Every business-file column that names an entity is in that entity's
// registry entry (a blockRef, or an owned cascadeRef), so a new referrer can't
// be forgotten: undoing the entity's creation waits on it, or takes it along.
import { getTableConfig, SQLiteTable, type AnySQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";

import type { EntityType } from "../../src/shared/entity-types";
import { ENTITY_REGISTRY } from "../src/local/activity";
import * as schema from "../src/local/schema";

const snake = (k: string) => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

const tables = (Object.values(schema) as unknown[])
  .filter((t): t is AnySQLiteTable => t instanceof SQLiteTable)
  .map((t) => {
    const { name, columns } = getTableConfig(t);
    return { name, columns: columns.map((c) => snake(c.name)) };
  });

// The columns that name each entity, by the schema's naming. An entity whose
// references go by another name (a sale's source_id) is checked by its own tests.
const REFERENCE_COLUMNS: Partial<Record<EntityType, RegExp>> = {
  customer: /(^|_)customer(_public)?_id$/,
  vehicle: /(^|_)vehicle_id$/,
  inventory_supplier: /(^|_)supplier_id$/,
  inventory_category: /^category_id$/,
  location: /^location_id$/,
  price_list: /^price_list_id$/,
  product_service: /(^|_)(product_service|catalog_item)_id$/,
  inventory_item: /(^|_)inventory_item_id$/,
  personnel: /^(personnel_id|technician_id|personnel_public_ids)$/,
};

describe("entity references", () => {
  for (const [type, pattern] of Object.entries(REFERENCE_COLUMNS)) {
    it(`name every ${type} reference column in the business file`, () => {
      const entity = ENTITY_REGISTRY[type as EntityType]!;
      const refs = tables.flatMap(({ name, columns }) =>
        name === entity.table ? [] : columns.filter((c) => pattern.test(c)).map((c) => `${name}.${c}`),
      );
      const known = [...entity.blockRefs, ...entity.cascadeRefs].map((r) => `${r.table}.${r.column}`);
      expect(refs.length).toBeGreaterThan(0);
      expect(refs.filter((ref) => !known.includes(ref))).toEqual([]);
    });
  }

  it("never name a table or column the business file doesn't have", () => {
    const columns = new Map(tables.map(({ name, columns }) => [name, new Set(columns)]));
    for (const entity of Object.values(ENTITY_REGISTRY)) {
      for (const { table, column } of [...entity.blockRefs, ...entity.cascadeRefs]) {
        expect(columns.get(table)?.has(column), `${table}.${column}`).toBe(true);
      }
    }
  });
});
