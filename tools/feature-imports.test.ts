// Feature imports run one way below the pages: a feature's page may compose
// another feature's tables and dialogs (a vehicle's page lists its
// appointments), but its other files and the other feature's never import
// each other both ways.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const FEATURES = "src/features";

/** Two features that still import each other below their pages, and why. */
const KNOWN_CYCLES = [
  // suppliers-orders holds two layers: suppliers sit below inventory (an item links its suppliers),
  // purchase orders above it (an order picks items). Splitting the module folder is an open question.
  "inventory <-> suppliers-orders",
];

function featureEdges() {
  const edges = new Set<string>();
  for (const feature of readdirSync(FEATURES)) {
    for (const file of readdirSync(join(FEATURES, feature), { recursive: true }) as string[]) {
      if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file) || /Page\.tsx$/.test(file)) continue;
      const source = readFileSync(join(FEATURES, feature, file), "utf8");
      for (const [, other] of source.matchAll(/from "@\/features\/([a-z-]+)\//g)) {
        if (other !== feature) edges.add(`${feature} -> ${other}`);
      }
    }
  }
  return edges;
}

describe("feature imports", () => {
  it("never run both ways between two features below their pages", () => {
    const edges = featureEdges();
    const cycles = [...edges]
      .map((edge) => edge.split(" -> "))
      .filter(([a, b]) => a < b && edges.has(`${b} -> ${a}`))
      .map(([a, b]) => `${a} <-> ${b}`);
    expect(cycles).toEqual(KNOWN_CYCLES);
  });
});
