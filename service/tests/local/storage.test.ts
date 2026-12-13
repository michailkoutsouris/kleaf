import { join } from "node:path";
import { eq } from "drizzle-orm";
import { integer, sqliteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it, onTestFinished } from "vitest";

import { openConnection, withWriteTransaction } from "../../src/local/database";
import { money, quantity, rate } from "../../src/local/schema";
import { roundTo } from "../../../src/shared/rounding";
import { tempFolder } from "./helpers";

const amounts = sqliteTable("amounts", {
  id: integer().primaryKey(),
  money: money(),
  rate: rate(),
  quantity: quantity(),
});

async function scratchDatabase() {
  const conn = openConnection(join(await tempFolder(), "scratch.db"), crypto.getRandomValues(new Uint8Array(32)));
  onTestFinished(() => void conn.raw.close());
  conn.raw.exec("CREATE TABLE amounts (id INTEGER PRIMARY KEY, money REAL, rate REAL, quantity REAL)");
  return conn;
}

// Hands the event loop to the other writers, so an unserialised wrapper would interleave them.
const tick = () => new Promise((resolve) => setImmediate(resolve));

describe("money, rate and quantity columns", () => {
  it("round on save to 3, 4 and 3 decimals (preserving 3-decimal currencies)", async () => {
    const conn = await scratchDatabase();
    await conn.db.insert(amounts).values({ id: 1, money: 19.9995, rate: 0.240049, quantity: 2.0005 });
    await conn.db.insert(amounts).values({ id: 2, money: -1.005, rate: 12.34565, quantity: 1e-7 });

    expect(conn.raw.prepare("SELECT money, rate, quantity FROM amounts ORDER BY id").all()).toEqual([
      { money: 20, rate: 0.24, quantity: 2.001 },
      { money: -1.005, rate: 12.3457, quantity: 0 },
    ]);
  });

  it("refuse a non-finite number", async () => {
    const conn = await scratchDatabase();
    await expect(async () => conn.db.insert(amounts).values({ id: 1, money: Number.NaN })).rejects.toThrow(TypeError);
  });

  it("round half away from zero on the printed digits", () => {
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(2.675, 2)).toBe(2.68);
    expect(roundTo(-2.675, 2)).toBe(-2.68);
    expect(roundTo(0.1 + 0.2, 2)).toBe(0.3);
    expect(roundTo(123456789.125, 2)).toBe(123456789.13);
    expect(roundTo(-0.0001, 2)).toBe(0);
  });
});

describe("the write transaction wrapper", () => {
  it("serialises concurrent writers whose bodies await", async () => {
    const conn = await scratchDatabase();
    await conn.db.insert(amounts).values({ id: 1, quantity: 0 });

    // Read, yield, write: unserialised, the increments would be lost.
    const increment = () =>
      withWriteTransaction(conn, async (tx) => {
        const [row] = await tx.select().from(amounts).where(eq(amounts.id, 1));
        await tick();
        await tx.update(amounts).set({ quantity: row.quantity! + 1 }).where(eq(amounts.id, 1));
      });
    await Promise.all([increment(), increment(), increment(), increment(), increment()]);

    expect(conn.raw.prepare("SELECT quantity FROM amounts").get()).toEqual({ quantity: 5 });
  });

  it("rolls back a failed awaited body fully and keeps working", async () => {
    const conn = await scratchDatabase();

    await expect(
      withWriteTransaction(conn, async (tx) => {
        await tx.insert(amounts).values({ id: 1, money: 10 });
        await tick();
        await tx.insert(amounts).values({ id: 2, money: 20 });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(conn.raw.prepare("SELECT count(*) AS n FROM amounts").get()).toEqual({ n: 0 });
    expect(conn.raw.inTransaction).toBe(false);

    await withWriteTransaction(conn, async (tx) => {
      await tx.insert(amounts).values({ id: 3, money: 30 });
    });
    expect(conn.raw.prepare("SELECT id FROM amounts").all()).toEqual([{ id: 3 }]);
  });
});
