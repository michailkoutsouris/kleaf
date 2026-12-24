// The cost of what was sold, through the real service, against a plain model that follows every single
// unit by hand: deliveries, sales, their edits and deletions, returns in good order and damaged, stock
// moved by hand, counted or taken to another location, and any of it undone in History, in whatever order a
// seed gives. `SEEDS=1-200` (a range) and `STEPS` try more of them.
import { describe, expect, it } from "vitest";

import { addLocation, call, mutate, versionOf } from "./helpers";
import { shop } from "./profit-shop";

/**
 * One piece of goods. `batch` is missing while it is owed (taken but not there yet). It counts at `guess` for who took it
 * beyond the stock, else at its cost, `typed` until that is known. `to` is where it goes once it comes.
 */
type Unit = { cost?: number; batch?: number; lot?: string; guess?: number; typed?: number; to?: { goods: Goods; batch: number } };
type Lots = Record<string, number>;

const lotByLot = (count: number, lots?: Lots) => (lots ? Object.entries(lots).flatMap(([name, quantity]) => Array<string>(quantity).fill(name)) : Array<undefined>(count).fill(undefined));
const without = (list: Unit[], unit: Unit) => void list.splice(list.indexOf(unit), 1);

/** One stock item's goods on the shelf, and the ones it owes. Whoever took some has them in a hand of their own. */
class Goods {
  /** As the business has it in its books. */
  stock = 0;
  shelf: Unit[] = [];
  owed: Unit[] = [];
  /** Came back before they were there, and count at no guess: they cost what comes next. */
  early: Unit[] = [];
  last?: number;
  constructor(readonly typedCost?: number) {}

  worth = (unit: Unit) => unit.guess ?? unit.cost ?? unit.typed ?? this.typedCost;
  clear() {
    Object.assign(this, { stock: 0, shelf: [], owed: [], early: [], last: undefined });
  }
  put({ cost, batch, lot }: Unit) {
    const waiting = this.owed.find((one) => !one.lot || one.lot === lot);
    if (waiting) {
      without(this.owed, waiting);
      Object.assign(waiting, { cost, batch, lot });
      return void waiting.to?.goods.put({ cost: cost ?? waiting.typed, batch: waiting.to.batch, lot });
    }
    if (cost !== undefined) {
      for (const unit of this.early.filter((one) => !one.lot || one.lot === lot)) {
        without(this.early, unit);
        Object.assign(unit, { cost, batch, lot });
      }
    }
    this.shelf.push({ cost, batch, lot });
  }
  arrive(count: number, cost: number | undefined, batch: number, lot?: string) {
    this.stock += count;
    this.last = cost ?? this.last;
    for (let i = 0; i < count; i++) this.put({ cost, batch, lot });
  }
  /** A stock-in that is undone later: the books have it, the shelf never does. */
  mistake(count: number) {
    this.stock += count;
  }
  undoMistake(count: number) {
    this.stock -= count;
    for (const unit of [...this.owed, ...this.early]) unit.guess ??= this.last ?? unit.typed;
  }
  /** Takes goods into `hand`: of these lots, and first of all like the ones in `again`; the oldest otherwise. */
  take(hand: Unit[], count: number, again: readonly Unit[] = [], lots?: Lots) {
    const wanted = [...again];
    for (const lot of lotByLot(count, lots)) {
      const fits = this.shelf.filter((unit) => !lot || unit.lot === lot).sort((a, b) => a.batch! - b.batch!);
      const like = wanted.find((one) => fits.some((unit) => unit.batch === one.batch));
      const unit = like ? fits.find((one) => one.batch === like.batch) : fits[0];
      const best = this.last ?? this.typedCost;
      const owed = unit ? undefined : (wanted.find((one) => one.batch === undefined) ?? { typed: best, guess: this.stock > 0 ? undefined : best, lot });
      this.stock -= 1;
      for (const one of [like, owed]) if (one && wanted.includes(one)) without(wanted, one);
      if (unit) without(this.shelf, unit);
      if (owed) this.owed.push(owed);
      if (owed && this.early.includes(owed)) without(this.early, owed);
      hand.push(owed ?? { ...unit, guess: like?.guess, typed: like?.typed });
    }
  }
  /** Gives goods of `hand` back: of these lots, the last taken first. Answers what they were. */
  giveBack(hand: Unit[], count: number, lots?: Lots): Unit[] {
    const back = lotByLot(count, lots).map((lot) => {
      const unit = hand.filter((one) => !lot || one.lot === lot).at(-1)!;
      without(hand, unit);
      return unit;
    });
    this.stock += count;
    // What was never there does not come back: it is only no longer owed.
    for (const unit of back) if (this.owed.includes(unit)) without(this.owed, unit);
    for (const unit of back) if (unit.batch !== undefined) this.put(unit);
    return back;
  }
}

const lotsOf = (units: readonly Unit[]): Lots | undefined =>
  units.some((unit) => unit.lot) ? units.reduce<Lots>((lots, { lot }) => ({ ...lots, [lot!]: (lots[lot!] ?? 0) + 1 }), {}) : undefined;
const asked = (lots: Lots | undefined) => (lots ? { lots: Object.entries(lots).map(([lotNumber, quantity]) => ({ lotNumber, quantity })) } : {});

type Kind = { id: string; sku: string; goods: Goods; product: string };
type Return = { id: string; month: string; line: Line; count: number; lots?: Lots; damaged: boolean; live: boolean; units: Unit[]; lost: Unit[] };
type Line = { goods: Goods; product: string; hand: Unit[] };
type Sale = { id: string; month: string; lines: Line[]; live: boolean; returns: Return[] };

/** Runs `steps` random steps of `seed`, and after each compares what every sale and return is said to have cost. */
async function run(seed: number, steps: number) {
  let state = seed * 2654435761;
  const random = (below: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
  const pick = <T>(list: readonly T[]): T | undefined => list[random(list.length)];
  const some = () => 1 + random(5);

  const { service, aegean, item, product, buy, sell, resell, cancel, giveBack, undoReturn, moveStock, profit } = await shop();
  const kinds: Kind[] = [];
  // Three kinds of goods, each at two places.
  const { id: warehouse } = await addLocation(service, "Warehouse", "warehouse");
  for (const locationId of [(await item("HERE")).locationId, warehouse]) {
    for (const [sku, more, typedCost] of [["PLAIN", {}, undefined], ["OWED", { allowNegativeStock: true, costPrice: 4 }, 4], ["LOTS", { trackingMode: "lot" }, undefined]] as const) {
      const { id } = await item(sku, { ...more, locationId });
      kinds.push({ id, sku, goods: new Goods(typedCost), product: (await product(`${sku} ${locationId}`, { inventoryItemId: id })).id as string });
    }
  }
  const sales: Sale[] = [];
  /** What happened to the goods so far; of a stock-in that was undone, only what the books said. */
  let story: Array<() => void> = [];
  const undoable: Array<{ entry: string; name: string; undo: () => void }> = [];
  const log: string[] = [];
  let [batch, months] = [0, 0];
  const month = (year: number) => `${year + Math.floor(months / 12)}-${String((months++ % 12) + 1).padStart(2, "0")}`;
  const happens = (step: () => void) => {
    story.push(step);
    step();
  };
  /** Lets the goods follow the step the service just took, and remembers how it is undone. */
  const did = async (name: string, step: () => void, undo: () => void) => {
    log.push(name);
    happens(step);
    const { entries } = (await call(service, "activity.list", { limit: 1 })) as any;
    undoable.push({ entry: entries[0].id, name, undo });
  };
  /** Goods that come in by hand: undone, they never did, and all that happened since happens again without them. */
  const comeIn = (name: string, goods: Goods, count: number, costNow: () => number | undefined, lot?: string) => {
    const step = () => goods.arrive(count, costNow(), ++batch, lot);
    return did(name, step, () => again(story.map((one) => (one === step ? () => goods.mistake(count) : one === story.at(-1) ? () => goods.undoMistake(count) : one))));
  };
  const again = (steps: Array<() => void>) => {
    story = steps;
    batch = 0;
    for (const { goods } of kinds) goods.clear();
    for (const sale of sales) {
      sale.live = false;
      for (const line of sale.lines) line.hand.length = 0;
      for (const back of sale.returns) Object.assign(back, { live: false, units: [], lost: [] });
    }
    for (const one of story) one();
  };
  const comesBack = (one: Return) => {
    if (one.live) return;
    one.live = true;
    const { goods, hand } = one.line;
    one.units = goods.giveBack(hand, one.count, one.lots);
    goods.early.push(...one.units.filter((unit) => unit.batch === undefined && unit.guess === undefined));
    one.lost = [];
    if (one.damaged) one.line.goods.take(one.lost, one.count, one.units, one.lots);
  };
  const goesAway = (one: Return) => {
    if (!one.live) return;
    one.live = false;
    const again = one.damaged ? one.line.goods.giveBack(one.lost, one.count, one.lots) : one.units;
    one.line.goods.take(one.line.hand, one.count, again, one.lots);
  };
  /** Gives all of a sale back and takes again what each line had, as undoing a change of it does. */
  const putBack = (sale: Sale, had: ReadonlyMap<Line, Unit[]>) => {
    const now = new Map(sale.lines.map((line) => [line, line.hand.map((unit) => ({ ...unit }))]));
    for (const line of sale.lines) {
      const was = had.get(line) ?? now.get(line)!;
      line.goods.giveBack(line.hand, line.hand.length);
      line.goods.take(line.hand, was.length, was, lotsOf(was));
    }
  };
  const copy = (line: Line) => line.hand.map((unit) => ({ ...unit }));
  const lotsSold = (line: any): Lots | undefined => (line.lots ? Object.fromEntries(line.lots.map((lot: any) => [lot.lotNumber, lot.quantity])) : undefined);

  /** Goods that leave by hand, and come back when that is undone. */
  const leave = (name: string, { goods }: Kind, count: number, lots?: Lots) => {
    let gone: Unit[];
    return did(name, () => goods.take((gone = []), count, [], lots), () => void goods.giveBack(gone, count));
  };
  const versionOfItem = (id: string) => versionOf(service, "inventory.getInventoryItem", id);

  const actions: Array<() => Promise<void>> = [
    async () => {
      const { id, sku, goods } = pick(kinds)!;
      const [count, cost, lot] = [some() + 2, 1 + random(30), sku === "LOTS" ? `L${random(3)}` : undefined];
      await buy(aegean, id, count, cost, asked(lot ? { [lot]: count } : undefined));
      happens(() => goods.arrive(count, cost, ++batch, lot));
      log.push(`buy ${count} ${sku} ${lot ?? ""} at ${cost}`);
    },
    async () => {
      const chosen = random(4) === 0 ? kinds.slice(0, 2) : [pick(kinds)!];
      const counts = chosen.map(some);
      if (chosen.some(({ goods, sku }, at) => sku !== "OWED" && goods.shelf.length < counts[at]!)) return;
      const day = month(2000);
      const saved = await sell(chosen.map((one, at) => ({ catalogItemId: one.product, quantity: counts[at] })), { date: `${day}-01` });
      const sale: Sale = { id: saved.id, month: day, live: true, returns: [], lines: chosen.map(({ goods, product: id }) => ({ goods, product: id, hand: [] })) };
      sales.push(sale);
      await did(`sell ${sale.id}: ${chosen.map(({ sku }, at) => `${counts[at]} ${sku}`).join(", ")}`, () => {
        sale.live = true;
        sale.lines.forEach((line, at) => line.goods.take(line.hand, counts[at]!, [], lotsSold(saved.items[at])));
      }, () => {
        sale.live = false;
        for (const line of sale.lines) line.goods.giveBack(line.hand, line.hand.length);
      });
    },
    async () => {
      const sale = pick(sales.filter((one) => one.live && one.lines.length === 1 && !one.returns.some((back) => back.live)));
      if (!sale) return;
      const [line, count, price] = [sale.lines[0]!, some(), random(5) === 0];
      const held = line.hand.length;
      if (price) {
        await resell(sale.id, held, { unitPrice: 11 + random(50) });
        return did(`price ${sale.id}`, () => {}, () => putBack(sale, new Map()));
      }
      if (count === held || (line.goods.typedCost === undefined && line.goods.shelf.length + held < count)) return;
      const saved = await resell(sale.id, count);
      let was: Unit[];
      await did(`edit ${sale.id} from ${held} to ${count}`, () => {
        was = copy(line);
        line.goods.giveBack(line.hand, held);
        line.goods.take(line.hand, count, [], lotsSold(saved.items[0]));
      }, () => putBack(sale, new Map([[line, was]])));
    },
    async () => {
      const sale = pick(sales.filter((one) => one.live && !one.returns.some((back) => back.live)));
      if (!sale) return;
      await cancel(sale.id);
      let had: Map<Line, Unit[]>;
      await did(`delete ${sale.id}`, () => {
        had = new Map(sale.lines.map((line) => [line, copy(line)]));
        sale.live = false;
        for (const line of sale.lines) line.goods.giveBack(line.hand, line.hand.length);
      }, () => {
        sale.live = true;
        putBack(sale, had);
      });
    },
    async () => {
      const sale = pick(sales.filter((one) => one.live && one.lines.some((line) => line.hand.length > 0)));
      if (!sale) return;
      const at = sale.lines.findIndex((line) => line.hand.length > 0);
      const line = sale.lines[at]!;
      const count = 1 + random(line.hand.length);
      const lots = lotsOf([...line.hand].sort(() => random(3) - 1).slice(0, count));
      const [damaged, day] = [random(2) === 0, month(2100)];
      const { returnId } = await giveBack(sale.id, count, { at, date: `${day}-01`, damaged, ...asked(lots) });
      const back: Return = { id: returnId, month: day, line, count, lots, damaged, live: false, units: [], lost: [] };
      sale.returns.push(back);
      await did(`return ${count} of ${sale.id}${damaged ? ", damaged" : ""} ${JSON.stringify(lots ?? "")}`, () => comesBack(back), () => goesAway(back));
    },
    async () => {
      const sale = pick(sales.filter((one) => one.returns.some((back) => back.live)));
      const back = sale && pick(sale.returns.filter((one) => one.live));
      if (!back) return;
      // Goods sold on since cannot go to their first sale again, but for ones that may be owed.
      const refused = await undoReturn(sale.id, back.id).then(() => false, (error) => error.status === 409 || Promise.reject(error));
      if (refused) return void log.push(`refused: delete a return of ${sale.id}`);
      await did(`delete a return of ${sale.id}`, () => goesAway(back), () => comesBack(back));
    },
    async () => {
      const { id, sku, goods } = pick(kinds)!;
      const [count, cost, lot]: [number, number, string?] = [some(), 1 + random(90), sku === "LOTS" ? `L${random(3)}` : undefined];
      await moveStock(id, "in", count, { unitCost: cost, ...asked(lot ? { [lot]: count } : undefined) });
      await comeIn(`put in ${count} ${sku} ${lot ?? ""} at ${cost}`, goods, count, () => cost, lot);
    },
    async () => {
      const kind = pick(kinds)!;
      const count = some();
      if (kind.goods.shelf.length < count && kind.sku !== "OWED") return;
      const lots = lotsOf(kind.goods.shelf.slice(0, count));
      await moveStock(kind.id, "out", count, asked(lots));
      await leave(`take out ${count} ${kind.sku}`, kind, count, lots);
    },
    async () => {
      const kind = pick(kinds.filter(({ sku }) => sku !== "LOTS"))!;
      const { id, sku, goods } = kind;
      const { currentStock, version } = (await call(service, "inventory.getInventoryItem", { id })) as any;
      const countedQuantity = Math.max(0, currentStock + random(7) - 3);
      const more = countedQuantity - currentStock;
      if (more === 0) return;
      await mutate(service, "inventory.reconcileStockCount", { items: [{ itemId: id, countedQuantity, expectedVersion: version }] });
      const name = `count ${countedQuantity} ${sku} where there were ${currentStock}`;
      if (more < 0) return leave(name, kind, -more);
      // What a count finds is worth what the others were.
      await comeIn(name, goods, more, () => goods.typedCost ?? goods.last);
    },
    async () => {
      // One way only: two places that owe each other goods can settle that in more than one order.
      const at = random(3);
      const [from, to, count] = [kinds[at]!, kinds[at + 3]!, some()];
      if (from.goods.shelf.length < count && from.sku !== "OWED") return;
      const lots = lotsOf(from.goods.shelf.slice(0, count));
      await mutate(service, "inventory.transferStock", { itemId: from.id, toLocationId: warehouse, quantity: count, expectedVersion: await versionOfItem(from.id), ...asked(lots) });
      happens(() => {
        const moved: Unit[] = [];
        from.goods.take(moved, count, [], lots);
        to.goods.stock += count;
        // They queue up there as they did here; the ones that are owed follow as they come.
        const queue = new Map<string, number>();
        for (const unit of moved) {
          const alike = `${unit.batch} ${unit.lot} ${unit.guess}`;
          const place = queue.get(alike) ?? ++batch;
          queue.set(alike, place);
          to.goods.last = from.goods.worth(unit) ?? to.goods.last;
          if (unit.batch === undefined) unit.to = { goods: to.goods, batch: place };
          else to.goods.put({ ...unit, batch: place });
        }
      });
      log.push(`move ${count} ${from.sku} ${JSON.stringify(lots ?? "")}`);
    },
  ];
  const undoOne = async () => {
    const one = pick(undoable.slice(-8));
    if (!one) return;
    // One that something later stands on is refused, and changes nothing.
    const { reversed } = (await call(service, "activity.reverse", { clientMutationId: crypto.randomUUID(), id: one.entry }).catch((error) => (error.status === 409 ? { reversed: false } : Promise.reject(error)))) as any;
    log.push(`${reversed ? "undo" : "refused: undo"} ${one.name}`);
    if (!reversed) return;
    undoable.splice(undoable.indexOf(one), 1);
    happens(one.undo);
  };

  let undone = 0;
  for (let step = 0; step < steps; step++) {
    await (random(3) === 0 ? undoOne() : pick(actions)!());
    undone += Number(log.at(-1)?.startsWith("undo") ?? false);
    const expected = new Map<string, number>();
    let known = true;
    /** What units of a line cost, as far as anybody knows. */
    const costOf = ({ goods }: Line, units: readonly Unit[]) => units.reduce((sum, unit) => {
      known &&= goods.worth(unit) !== undefined;
      return sum + (goods.worth(unit) ?? 0);
    }, 0);
    for (const sale of sales.filter((one) => one.live)) {
      const back = sale.returns.filter((one) => one.live);
      expected.set(sale.month, [...sale.lines.map((line) => costOf(line, line.hand)), ...back.map((one) => costOf(one.line, one.units))].reduce((sum, cost) => sum + cost, 0));
      for (const one of back) expected.set(one.month, one.damaged ? 0 : 0 - costOf(one.line, one.units));
    }
    const { byMonth, totals } = await profit("2000-01-01", "2199-12-31");
    const told = `seed ${seed}, step ${step}:\n${log.join("\n")}`;
    const said = new Map(byMonth.map((one: any) => [one.key, one.cost]));
    expect(Object.fromEntries(said), told).toEqual(Object.fromEntries([...expected].sort(([a], [b]) => a.localeCompare(b))));
    if (known) expect(totals.unknownNet, told).toBe(0);
  }
  return undone;
}

const [first, last = first] = (process.env.SEEDS ?? "1-10").split("-").map(Number) as [number, number?];

describe("what goods cost, over a random history", () => {
  it.each(Array.from({ length: last! - first + 1 }, (_, at) => first + at))("is what following every unit by hand says (seed %i)", async (seed) => {
    expect(await run(seed, Number(process.env.STEPS ?? 60))).toBeGreaterThan(0);
  }, 60_000);
});
