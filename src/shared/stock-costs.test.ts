import { describe, expect, it } from "vitest";

import { stockCosts, type CostedMovement } from "./stock-costs";

let ids = 0;
/** A movement of one item: a delivery in, a sale's out, unless `more` says otherwise. */
const move = (quantity: number, unitCost: number | null = null, more: Partial<CostedMovement> = {}): CostedMovement => ({ id: `MOV-${++ids}`, itemId: "ITM-1", quantity, unitCost, delivery: quantity > 0, ...more });
const sale = (quantity: number, id: string, more: Partial<CostedMovement> = {}) => move(quantity, null, { record: id, delivery: false, ...more });
const cost = (movements: CostedMovement[], id: string, quantity: number, item = "ITM-1") => stockCosts(movements).ofRecord(id, item, quantity);
const lot = (name: string, quantity: number) => ({ named: [{ name, quantity }] });

describe("the cost of what left stock", () => {
  it("is that of the oldest deliveries first: ten at 5 and ten at 6, twelve sold cost 62, and the next eight 48", () => {
    const movements = [move(10, 5), move(10, 6), sale(-12, "SAL-1"), sale(-8, "SAL-2")];
    expect(cost(movements, "SAL-1", 12)).toEqual({ quantity: 12, known: 12, cost: 62 });
    expect(cost(movements, "SAL-2", 8)).toEqual({ quantity: 8, known: 8, cost: 48 });
  });

  it("goes back to where it was when a sale is edited, and a return has a cost of its own", () => {
    const edited = [move(10, 5), move(10, 6), sale(-12, "SAL-1"), sale(3, "SAL-1"), sale(-4, "SAL-2")];
    // The last taken come back first: two at 6 and one at 5, and are sold again before the rest.
    expect(cost(edited, "SAL-1", 9)).toEqual({ quantity: 9, known: 9, cost: 45 });
    expect(cost(edited, "SAL-2", 4)).toEqual({ quantity: 4, known: 4, cost: 23 });
    const back = sale(3, "SAL-1", { returned: true });
    const costs = stockCosts([move(10, 5), move(10, 6), sale(-12, "SAL-1"), back]);
    expect(costs.ofRecord("SAL-1", "ITM-1", 12, [back.id])).toEqual({ quantity: 12, known: 12, cost: 62 });
    // Two lines of one item share what is still out, and the one that came back has its own.
    expect([costs.ofRecord("SAL-1", "ITM-1", 3, [back.id]).cost, costs.ofRecord("SAL-1", "ITM-1", 9).cost]).toEqual([17, 45]);
    expect(costs.ofMovement(back.id)).toEqual({ quantity: 3, known: 3, cost: 17 });
  });

  it("is a lot's or a serial's own, whichever came first, and stays so when the goods come back", () => {
    const lots = [move(5, 2, lot("OLD", 5)), move(5, 3, lot("NEW", 5)), sale(-2, "SAL-1", lot("NEW", 2))];
    expect(cost(lots, "SAL-1", 2).cost).toBe(6);
    const both = sale(-6, "SAL-2", { named: [{ name: "OLD", quantity: 3 }, { name: "NEW", quantity: 3 }] });
    const back = sale(2, "SAL-2", { ...lot("OLD", 2), returned: true });
    const costs = stockCosts([...lots.slice(0, 2), both, back]);
    expect(costs.ofMovement(back.id).cost).toBe(4);
    // Each line of the sale at its own lot's price.
    expect([costs.ofRecord("SAL-2", "ITM-1", 3, [back.id], lot("OLD", 3).named).cost, costs.ofRecord("SAL-2", "ITM-1", 3, [], lot("NEW", 3).named).cost]).toEqual([6, 9]);
    const serials = [move(2, 100, { named: [{ name: "A", quantity: 1 }, { name: "B", quantity: 1 }] }), move(1, 150, lot("C", 1)), sale(-2, "SAL-1", { named: [{ name: "C", quantity: 1 }, { name: "B", quantity: 1 }] }), sale(1, "SAL-1", lot("C", 1)), sale(-1, "SAL-2", lot("C", 1))];
    expect([cost(serials, "SAL-1", 1).cost, cost(serials, "SAL-2", 1).cost]).toEqual([100, 150]);
  });

  it("stays unknown where nobody knows it, and says for how many units", () => {
    const movements = [move(4, null, { delivery: false }), move(6, 5), sale(-6, "SAL-1")];
    expect(cost(movements, "SAL-1", 6)).toEqual({ quantity: 6, known: 2, cost: 10 });
    expect(cost(movements, "SAL-1", 3)).toEqual({ quantity: 3, known: 1, cost: 5 });
    expect(cost(movements, "SAL-9", 3)).toEqual({ quantity: 3, known: 0, cost: 0 });
    // Goods a supplier sent free did cost something known: nothing.
    expect(cost([move(2, 0), sale(-2, "SAL-1")], "SAL-1", 2)).toEqual({ quantity: 2, known: 2, cost: 0 });
  });

  it("is the last one known for goods sold before they were delivered, else the one typed on the item, else the delivery's that fills them", () => {
    const movements = [move(1, 5), sale(-3, "SAL-1"), move(4, 8), sale(-2, "SAL-2"), move(5, 9), sale(-1, "SAL-3")];
    expect(cost(movements, "SAL-1", 3).cost).toBe(15);
    expect(cost(movements, "SAL-2", 2).cost).toBe(16);
    expect(cost(movements, "SAL-3", 1).cost).toBe(9);
    expect(cost([sale(-3, "SAL-1", { unitCost: 7 }), move(3, 8)], "SAL-1", 3).cost).toBe(21);
    expect(cost([sale(-3, "SAL-1"), move(2, 8)], "SAL-1", 3)).toEqual({ quantity: 3, known: 2, cost: 16 });
    // Cancelled, the goods that filled the sale are on the shelf at what they cost; what never came is not.
    expect(cost([move(1, 5), sale(-3, "SAL-1"), move(1, 8), sale(3, "SAL-1"), sale(-2, "SAL-2")], "SAL-2", 2).cost).toBe(13);
  });

  it("moves along to another location", () => {
    const out = move(-4);
    const movements = [move(3, 5), move(3, 6), out, move(4, 99, { of: out.id, itemId: "ITM-2" }), sale(-4, "SAL-1", { itemId: "ITM-2" }), sale(-2, "SAL-2")];
    expect([cost(movements, "SAL-1", 4, "ITM-2").cost, cost(movements, "SAL-2", 2).cost]).toEqual([21, 12]);
  });

  it("follows goods moved before they were delivered, as many of them as came", () => {
    const [out, on] = [move(-3), move(-2, null, { itemId: "ITM-2" })];
    const movements = [out, move(3, null, { of: out.id, itemId: "ITM-2" }), sale(-1, "SAL-1", { itemId: "ITM-2" }), on, move(2, null, { of: on.id, itemId: "ITM-3" }), sale(-2, "SAL-1", { itemId: "ITM-3" })];
    const costs = stockCosts([...movements, move(2, 8)]);
    expect([costs.ofRecord("SAL-1", "ITM-2", 1), costs.ofRecord("SAL-1", "ITM-3", 2)]).toEqual([{ quantity: 1, known: 1, cost: 8 }, { quantity: 2, known: 1, cost: 8 }]);
    // Back where they came from without ever having been delivered, they are owed no longer.
    const home = move(-3, null, { itemId: "ITM-2" });
    expect(cost([...movements.slice(0, 2), home, move(3, null, { of: home.id }), move(3, 8), sale(-3, "SAL-1")], "SAL-1", 3).cost).toBe(24);
  });

  it("is that of the goods themselves where a return names units sold before their item was tracked", () => {
    const back = sale(2, "SAL-1", { ...lot("L1", 2), returned: true });
    const movements = [move(5, 5), sale(-5, "SAL-1"), back, move(2, 9, lot("L2", 2)), sale(-4, "SAL-2", { named: [{ name: "L1", quantity: 2 }, { name: "L2", quantity: 2 }] })];
    const costs = stockCosts(movements);
    expect([costs.ofRecord("SAL-1", "ITM-1", 5, [back.id]).cost, costs.ofMovement(back.id).cost, costs.ofRecord("SAL-2", "ITM-1", 4).cost]).toEqual([25, 10, 28]);
  });

  it("is as it was before a change of a sale that is undone, whatever was sold in between", () => {
    const undo = (entry: string, moves: number) => ({ undo: { entry, moves } });
    // Its deletion: SAL-1's own six come back to it, not the five at 1 delivered since.
    const deleted = [move(5, 5), move(5, 6), sale(-6, "SAL-1"), sale(6, "SAL-1"), sale(-5, "SAL-2"), sale(5, "SAL-2"), sale(-6, "SAL-1", undo("ACT-1", 1)), sale(-1, "SAL-3")];
    expect([cost(deleted, "SAL-1", 6).cost, cost(deleted, "SAL-3", 1).cost]).toEqual([31, 6]);
    // An edit from 2 to 3 while the fives were free again: undone, it is the two at 9 again.
    const edited = [move(2, 5), move(9, 9), sale(-2, "SAL-1"), sale(-2, "SAL-2"), sale(2, "SAL-1"), sale(2, "SAL-2"), sale(-3, "SAL-2"), sale(3, "SAL-2", undo("ACT-2", 2)), sale(-2, "SAL-2", undo("ACT-2", 2)), sale(-2, "SAL-3")];
    expect([cost(edited, "SAL-2", 2).cost, cost(edited, "SAL-3", 2).cost]).toEqual([18, 10]);
    // One that moved no stock (a price) still gives it all back and takes it again.
    const priced = [move(2, 5), move(9, 9), sale(-3, "SAL-1"), sale(3, "SAL-1", undo("ACT-3", 0)), sale(-3, "SAL-1", undo("ACT-3", 0))];
    expect(cost(priced, "SAL-1", 3).cost).toBe(19);
  });

  it("is that of the units that were never there no longer, once an arrival is undone", () => {
    const wrong = move(10, 99, { delivery: false });
    const undone = move(-10, null, { undoes: wrong.id });
    expect(cost([move(10, 5), wrong, undone, sale(-10, "SAL-1")], "SAL-1", 10).cost).toBe(50);
    // Sold meanwhile: the sale has the goods that were really there.
    expect(cost([wrong, move(10, 5), move(10, 6), sale(-12, "SAL-1"), undone], "SAL-1", 12).cost).toBe(62);
    // Nor is it the last cost known.
    expect(cost([move(1, 5), wrong, undone, sale(-3, "SAL-1")], "SAL-1", 3).cost).toBe(15);
    // Nor what goods cost that were moved, returned or oversold while it stood.
    const [five, moved] = [move(10, 5), move(-5)];
    const there = [move(5, null, { of: moved.id, itemId: "ITM-2", delivery: false }), sale(-5, "SAL-1", { itemId: "ITM-2" })];
    expect(cost([wrong, five, moved, ...there, undone], "SAL-1", 5, "ITM-2").cost).toBe(25);
    expect(cost([wrong, moved, ...there, five, undone], "SAL-1", 5, "ITM-2").cost).toBe(25);
    const back = sale(1, "SAL-1", { returned: true });
    for (const damaged of [[], [move(-1, null, { of: back.id })]]) {
      for (const movements of [[wrong, five, sale(-2, "SAL-1"), back, ...damaged, undone], [wrong, sale(-2, "SAL-1"), back, ...damaged, five, undone]]) {
        const costs = stockCosts(movements);
        expect([costs.ofRecord("SAL-1", "ITM-1", 2, [back.id]).cost, costs.ofMovement(back.id).cost]).toEqual([10, 5]);
      }
    }
    // Nothing came for them: the typed cost. Something did, at whatever other cost was known before: its own, but for what was sold beyond the stock.
    const typed = (quantity: number) => sale(-quantity, "SAL-1", { unitCost: 4 });
    expect(cost([wrong, typed(12), undone], "SAL-1", 12).cost).toBe(48);
    expect(cost([wrong, typed(12), five, move(5, 5), undone], "SAL-1", 12).cost).toBe(58);
    expect(cost([move(1, 6), sale(-1, "SAL-2"), wrong, typed(3), five, undone], "SAL-1", 3).cost).toBe(15);
    const lost = move(-2);
    expect(cost([move(2, 5), move(2, 6), lost, sale(-1, "SAL-1"), move(2, 5, { undoes: lost.id }), sale(-3, "SAL-2")], "SAL-2", 3).cost).toBe(16);
  });

  it("goes with damaged goods as they come back and leave, and to the sale again when the return is deleted", () => {
    const back = sale(5, "SAL-2", { returned: true });
    const damaged = move(-5, null, { of: back.id });
    const movements = [move(10, 5), move(10, 9), sale(-10, "SAL-1"), sale(-5, "SAL-2"), sale(10, "SAL-1", { returned: true }), back, damaged, sale(-15, "SAL-3")];
    expect(cost(movements, "SAL-3", 15).cost).toBe(95);
    const found = move(5, null, { of: damaged.id, delivery: false });
    const again = [...movements.slice(0, 5), back, damaged, found, sale(-5, "SAL-2", { of: found.id }), sale(-15, "SAL-3")];
    expect([cost(again, "SAL-2", 5).cost, cost(again, "SAL-3", 15).cost]).toEqual([45, 95]);
  });
});
