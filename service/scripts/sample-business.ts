// Creates the synthetic sample business file: made-up records in every module,
// written through the local service's dispatch (src/local/sample-business.ts).
//   bun run sample [folder] [--seed <n>] [--date <YYYY-MM-DD>]
// folder  where to create it, a new or empty folder (default: ./sample-business.kleaf)
// --seed  draws the made-up values and public ids (default 1); the same seed and date give the same records
// --date  the business date the records are placed around (default: 2026-11-02, SAMPLE_TODAY)
// Its passphrase and recovery key are the sample-only ones in CONTRIBUTING.md.
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { generateSampleBusiness } from "../src/local/sample-business";
import { createLocalService } from "../src/local/service";
import { isCalendarDate } from "../../src/shared/business-dates";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { seed: { type: "string", default: "1" }, date: { type: "string" } },
});
const seed = Number(values.seed);
if (!Number.isInteger(seed) || seed < 0) throw new Error("--seed takes a whole number");
if (values.date && !isCalendarDate(values.date)) throw new Error("--date takes YYYY-MM-DD");

const path = resolve(positionals[0] ?? "sample-business.kleaf");
const service = createLocalService();
const sample = await generateSampleBusiness(service, path, { seed, today: values.date });
await service.lock();

const records = Object.values(sample.counts).reduce((sum, n) => sum + n, 0);
console.log(`Created the sample business file at ${path}
  ${records} changes through dispatch, seed ${sample.seed}, placed around ${sample.today}
  Passphrase:   ${sample.passphrase}
  Recovery key: ${sample.recoveryKey}
Every record in it is made up. Open it in the app (File > Open Business File…), or serve it with
  KLEAF_BUSINESS_FILE="${path}" bun run dev:local`);
