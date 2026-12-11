// This computer's measurements for docs/packaging-spike.md, which CI keeps:
// test-results/measurements/, the same folder from wherever the run starts.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const MEASUREMENTS = fileURLToPath(new URL("../../test-results/measurements/", import.meta.url));

/** Adds `values` to the JSON object in `file` (in MEASUREMENTS), which starts empty. */
export async function mergeMeasurements(file: string, values: Record<string, unknown>) {
  const path = join(MEASUREMENTS, file);
  const current = JSON.parse(await readFile(path, "utf8").catch(() => "{}"));
  await mkdir(MEASUREMENTS, { recursive: true });
  await writeFile(path, JSON.stringify({ ...current, ...values }, null, 2));
}

/** Adds `values` to <platform>-<arch>.json in MEASUREMENTS. */
export const recordMeasurements = (values: Record<string, unknown>) => mergeMeasurements(`${process.platform}-${process.arch}.json`, values);
