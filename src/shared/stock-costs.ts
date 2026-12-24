// What the goods that left stock had cost, worked out from the stock movements alone: they are gone
// through in the order they were entered, the oldest delivery is used up first, and a lot's or a
// serial's units go at their own price. Ten bought at 5 and ten at 6, twelve sold: 62.
//
// Every unit out of stock is in somebody's hands (`Holder`): the sale or repair order that took it, or
// the movement alone (damaged, moved, taken out by hand). What comes back comes out of those hands, so
// it is the very units that left, at their own cost and in their old place in the queue.
//
// Goods may leave before they were entered: they are `short`, and the next arrival is them, wherever they
// are by then. One object stands for them in every list, so what comes for them is said once, and ones that
// went to another location go on there as they come. A stock-in undone in History is left out from the
// start: whoever had its goods was short of them.
//
// Nothing keeps this anywhere. A cost nobody knows stays unknown (`known` counts the units whose
// cost is known): it is never taken for nothing.
import { roundQuantity } from "./rounding";

/** Units with a name of their own: a lot, or a serial (one unit). */
export interface NamedUnits {
  name: string;
  quantity: number;
}

/** A stock movement, as far as costs go. */
export interface CostedMovement {
  id: string;
  itemId: string;
  /** Above zero into stock, below zero out of it. */
  quantity: number;
  /** What a unit cost by what was typed or ordered, without tax; null when nobody said. */
  unitCost: number | null;
  /** Ordered goods: with no price nobody knows their cost, where goods found in a count are worth what the others were. */
  delivery?: boolean;
  /** The sale or repair order whose goods these are; without one the movement stands alone. */
  record?: string;
  /** A return brought them back, which is no change of the record itself. */
  returned?: boolean;
  /** The movement whose very units these are, on their way on: damaged goods come back and go, a transfer arrives. */
  of?: string;
  /** The movement standing alone that this undoes: one that brought goods in never counted, one that took some gives them back. */
  undoes?: string;
  /** Undoes a change of `record`: the History entry, and how many movements of this item that change had made. */
  undo?: { entry: string; moves: number };
  named?: readonly NamedUnits[];
}

/** Some units and their cost: `cost` is that of the `known` ones. */
export interface UnitsCost {
  quantity: number;
  known: number;
  cost: number;
}

/** Units of one arrival, on the shelf or in somebody's hands. */
interface Layer {
  /** Its place in the order of arrival: units that come back go in where they were. */
  age: number;
  quantity: number;
  cost: number | null;
  name?: string;
  /** What they count at for who took them before they were there, whatever they cost once they came: the best guess then. */
  guess?: number | null;
  /** What they count at where nobody knows any other: the cost typed on the item as they were taken, for short ones the best guess. */
  typed?: number | null;
  /** Taken when nothing was left: they are not there yet, and the next arrival is them. */
  short?: boolean;
  /** Moved to another location while short: where they go, and their place there, as they come. */
  to?: { shelf: Shelf; age: number };
  /** The two parts they were cut into since (`cut`). */
  parts?: [Layer, Layer];
}

interface Holder {
  shelf: Shelf;
  units: Layer[];
  /** The units before each of the record's own movements, the latest last, for an undo to take again. */
  before: Layer[][];
  undoing?: { entry: string; wanted: Layer[] };
}

interface Shelf {
  /** How many there were as far as the business knew, a stock-in it undid later included. */
  stock: number;
  /** By age. */
  layers: Layer[];
  /** What was taken beyond the stock there was, the earliest first. */
  short: Layer[];
  /** What a customer brought back while it was short, unless it counts at a guess: it cost what the next goods do. */
  early: Layer[];
  /** What the last arrival cost, where known: the guess for units taken when nothing is left. */
  lastCost: number | null;
}

const NOTHING: UnitsCost = { quantity: 0, known: 0, cost: 0 };
const counted = ({ guess, cost, typed }: Layer) => guess ?? cost ?? typed ?? null;
const plus = (a: UnitsCost, b: UnitsCost): UnitsCost => ({ quantity: roundQuantity(a.quantity + b.quantity), known: roundQuantity(a.known + b.known), cost: a.cost + b.cost });
const costOf = (layers: readonly Layer[]): UnitsCost =>
  layers.reduce((sum, layer) => {
    const cost = counted(layer);
    return plus(sum, { quantity: layer.quantity, known: cost == null ? 0 : layer.quantity, cost: (cost ?? 0) * layer.quantity });
  }, NOTHING);
/** What `quantity` of such units cost, at their average. */
const share = (units: UnitsCost, quantity: number): UnitsCost => {
  const part = units.quantity > 0 ? quantity / units.quantity : 0;
  return { quantity, known: roundQuantity(units.known * part), cost: units.cost * part };
};
const total = (layers: readonly Layer[]) => roundQuantity(layers.reduce((sum, layer) => sum + layer.quantity, 0));

/** Up to `quantity` of a layer, and what is over. Every list that has the layer has both from then on, by `whole`. */
function cut(layer: Layer, quantity: number): [Layer, Layer?] {
  if (layer.quantity <= quantity) return [layer];
  return (layer.parts = [{ ...layer, quantity }, { ...layer, quantity: roundQuantity(layer.quantity - quantity) }]);
}
/** The layers of a list as they are by now. */
const whole = (layers: readonly Layer[]): Layer[] => layers.flatMap((layer) => (layer.parts ? whole(layer.parts) : [layer]));
const copies = (layers: readonly Layer[]) => whole(layers).map((layer) => ({ ...layer }));

/** Parts the layers into up to `quantity` of the ones that fit, in order, and the others. */
function draw(from: readonly Layer[], quantity: number, fits: (layer: Layer) => boolean = () => true): [Layer[], Layer[]] {
  const [taken, left]: [Layer[], Layer[]] = [[], []];
  let missing = quantity;
  for (const [at, layer] of from.entries()) {
    if (missing <= 0) return [taken, left.concat(from.slice(at))];
    const [part, over] = fits(layer) ? cut(layer, missing) : [undefined, layer];
    if (part) taken.push(part);
    if (over) left.push(over);
    missing = roundQuantity(missing - (part?.quantity ?? 0));
  }
  return [taken, left];
}

/** Puts units on the shelf where their age belongs, once they made up for what was taken beyond the stock. */
function store(shelf: Shelf, { quantity, age, cost, name }: Layer) {
  // A lot's units are not another's.
  const isOf = (gap: Layer) => !gap.name || !name || gap.name === name;
  const come = (gap: Layer) => Object.assign(gap, { age, cost, name: name ?? gap.name, short: false });
  let left = quantity;
  while (left > 0 && shelf.short.some(isOf)) {
    const at = shelf.short.findIndex(isOf);
    const [came, over] = cut(shelf.short[at]!, left);
    shelf.short.splice(at, 1, ...(over ? [over] : []));
    left = roundQuantity(left - came.quantity);
    come(came);
    if (came.to) store(came.to.shelf, { ...came, age: came.to.age, cost: cost ?? came.typed ?? null });
  }
  if (left <= 0) return;
  if (cost != null) shelf.early.filter(isOf).forEach(come);
  shelf.early = shelf.early.filter((layer) => layer.short);
  const at = shelf.layers.findIndex((one) => one.age > age);
  shelf.layers.splice(at < 0 ? shelf.layers.length : at, 0, { quantity: left, age, cost, name });
}

/**
 * What leaves the shelf, the units of a name each by themselves: the `wanted` ones first, then the oldest, and the rest is
 * short. What was taken beyond the stock counts at a guess from then on. What the business had and yet was not there (moved
 * before its delivery was entered, or a stock-in undone since) counts at what comes for it.
 */
function take(shelf: Shelf, holder: Holder, { quantity, unitCost, named = [] }: CostedMovement, wanted: Layer[]) {
  let beyond = Math.max(0, -shelf.stock);
  const some = (count: number, name?: string) => {
    let left = count;
    const isOf = (layer: Layer) => !name || !layer.name || layer.name === name;
    const from = (most: number, fits: (layer: Layer) => boolean, { guess, typed }: Pick<Layer, "guess" | "typed">) => {
      const [taken, kept] = draw(shelf.layers, Math.min(most, left), fits);
      shelf.layers = kept;
      left = roundQuantity(left - total(taken));
      holder.units.push(...taken.map((layer) => ({ ...layer, name: layer.name ?? name, guess, typed })));
      return total(taken);
    };
    // The wanted ones count at what they did.
    for (const own of wanted) {
      if (!own.short) own.quantity = roundQuantity(own.quantity - from(own.quantity, (layer) => layer.age === own.age && isOf(layer), own));
    }
    from(left, isOf, { typed: unitCost });
    if (left <= 0) return;
    const [again, others] = draw(wanted, left, (layer) => layer.short === true && isOf(layer));
    wanted.splice(0, wanted.length, ...others);
    shelf.early = shelf.early.filter((layer) => !again.includes(layer));
    left = roundQuantity(left - total(again));
    const guess = shelf.lastCost ?? unitCost;
    const guessed = Math.min(left, beyond);
    beyond = roundQuantity(beyond - guessed);
    const owed = [{ quantity: roundQuantity(left - guessed) }, { quantity: guessed, guess }].filter((one) => one.quantity > 0)
      .map((one): Layer => ({ ...one, age: NaN, cost: null, name, typed: guess, short: true }));
    shelf.short.push(...again, ...owed);
    holder.units.push(...again, ...owed);
  };
  for (const one of named) some(one.quantity, one.name);
  some(roundQuantity(-quantity - named.reduce((sum, one) => sum + one.quantity, 0)));
}

/** What comes back out of somebody's hands: the named units first, then the ones taken last. */
function giveBack(holder: Holder, { quantity, named = [] }: CostedMovement): Layer[] {
  const back: Layer[] = [];
  let units = whole(holder.units).reverse();
  const some = (count: number, fits: (layer: Layer) => boolean) => {
    const [given, kept] = draw(units, count, fits);
    units = kept;
    back.push(...given);
    return given;
  };
  for (const { name, quantity: ofName } of named) {
    const missing = roundQuantity(ofName - total(some(ofName, (layer) => layer.name === name)));
    // Sold before their item was tracked as it is now, they have this name from here on.
    for (const layer of some(missing, (one) => !named.some((other) => other.name === one.name))) layer.name = name;
  }
  some(roundQuantity(quantity - total(back)), () => true);
  holder.units = units.reverse();
  // Units that were not there yet do not come back: they are only no longer missing.
  const { shelf } = holder;
  if (back.some((layer) => layer.short)) shelf.short = whole(shelf.short).filter((layer) => !back.includes(layer));
  return back;
}

export interface StockCosts {
  /** What the units one movement brought in cost. */
  ofMovement: (id: string) => UnitsCost;
  /**
   * What `quantity` of an item sold on a record cost: what the movements `back` brought back of it had, and the
   * rest what is still out, or the `named` lots and serials of that.
   */
  ofRecord: (record: string, itemId: string, quantity: number, back?: readonly string[], named?: readonly NamedUnits[]) => UnitsCost;
}

/** Goes through `movements`, every one of the business in the order they were entered. */
export function stockCosts(movements: readonly CostedMovement[]): StockCosts {
  const shelves = new Map<string, Shelf>();
  const holders = new Map<string, Holder>();
  /** What each movement brought in. */
  const brought = new Map<string, Layer[]>();
  const broughtBy = (id: string | undefined) => whole(brought.get(id ?? "") ?? []);
  const neverIn = new Set(movements.flatMap(({ quantity, undoes }) => (quantity < 0 && undoes ? [undoes] : [])));
  let arrivals = 0;

  for (const movement of movements) {
    const { id, itemId, quantity, unitCost, record, of, undoes, undo, named = [] } = movement;
    const out = quantity < 0;
    if (quantity === 0) continue;
    const shelf = shelves.get(itemId) ?? { stock: 0, layers: [], short: [], early: [], lastCost: null };
    shelves.set(itemId, shelf);
    shelf.stock = roundQuantity(shelf.stock + quantity);
    if (neverIn.has(id)) continue;
    if (out && undoes) {
      // Whatever nothing came for yet was taken beyond the stock after all.
      for (const layer of [...shelf.short, ...shelf.early]) layer.guess ??= shelf.lastCost ?? layer.typed;
      continue;
    }
    const key = record ? `${record}:${itemId}` : out ? id : (undoes ?? of ?? id);
    let holder = holders.get(key);
    if (!holder && out) {
      holder = { shelf, units: [], before: [] };
      holders.set(key, holder);
    }
    // An undo leaves the record as it was before the change it undoes, which is the last one that stands.
    if (holder && undo && holder.undoing?.entry !== undo.entry) {
      holder.undoing = { entry: undo.entry, wanted: undo.moves > 0 ? (holder.before.splice(-undo.moves)[0] ?? []) : copies(holder.units) };
    } else if (holder && record && !undo && !of && !movement.returned) {
      holder.before.push(copies(holder.units));
    }

    if (out) {
      // What is short is not copied: it is the same goods, whoever has them now.
      take(shelf, holder!, movement, undo ? holder!.undoing!.wanted : broughtBy(of).map((layer) => (layer.short ? layer : { ...layer })));
      continue;
    }
    if (holder && holder.shelf !== shelf) {
      // A transfer's units are the ones that left the other item, new here; the ones still short follow as they come.
      for (const layer of whole(holder.units)) {
        const age = arrivals++;
        shelf.lastCost = counted(layer) ?? shelf.lastCost;
        if (layer.short) layer.to = { shelf, age };
        else store(shelf, { ...layer, age, cost: layer.cost ?? layer.typed ?? null });
      }
      continue;
    }
    const back = holder ? giveBack(holder, movement) : [];
    const arrived: Layer[] = [];
    const arrive = (wanted: number, name?: string) => {
      const missing = roundQuantity(wanted - total([...back, ...arrived].filter((layer) => !name || layer.name === name)));
      if (missing > 0) arrived.push({ age: arrivals++, quantity: missing, cost: unitCost ?? (movement.delivery ? null : shelf.lastCost), name });
    };
    for (const one of named) arrive(one.quantity, one.name);
    arrive(quantity);
    brought.set(id, [...back, ...arrived]);
    for (const layer of back) if (!layer.short) store(shelf, layer);
    for (const layer of arrived) {
      shelf.lastCost = layer.cost ?? shelf.lastCost;
      store(shelf, layer);
    }
    if (movement.returned) shelf.early.push(...back.filter((layer) => layer.short && layer.guess == null));
  }

  return {
    ofMovement: (id) => costOf(broughtBy(id)),
    ofRecord: (record, itemId, quantity, back = [], named = []) => {
      const out = whole(holders.get(`${record}:${itemId}`)?.units ?? []);
      const returned = back.flatMap(broughtBy);
      const own = named.flatMap(({ name, quantity: ofName }) => {
        const units = costOf(out.filter((layer) => layer.name === name));
        // Lines that share a record's units (a repair order's) have no more of a lot than is still out.
        const left = Math.min(units.quantity, roundQuantity(ofName - total(returned.filter((layer) => layer.name === name))));
        return left > 0 ? [share(units, left)] : [];
      });
      const before = costOf(returned);
      return plus(before, share(own.length > 0 ? own.reduce(plus) : costOf(out), roundQuantity(quantity - before.quantity)));
    },
  };
}
