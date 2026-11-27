// This computer's measurements for docs/packaging-spike.md, which CI keeps:
// test-results/measurements/, the same folder from wherever the run starts.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const MEASUREMENTS = fileURLToPath(new URL("../../test-results/measurements/", import.meta.url));

/** Adds `values` to <platform>-<arch>.json in MEASUREMENTS. */
export async function recordMeasurements(values: Record<string, unknown>) {
  const file = join(MEASUREMENTS, `${process.platform}-${process.arch}.json`);
  await mkdir(MEASUREMENTS, { recursive: true });
  const current = JSON.parse(await readFile(file, "utf8").catch(() => "{}"));
  await writeFile(file, JSON.stringify({ ...current, ...values }, null, 2));
}
