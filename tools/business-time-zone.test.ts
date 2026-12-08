// @vitest-environment node
// The business time zone decides what "today", a period and a business date
// are. This search keeps a hard-coded zone and the UTC calendar day (an ISO
// timestamp cut to its date or month) out of the handlers and the UI: dates
// come from businessToday / businessDate (src/lib/formats.ts) in the UI and
// from businessToday / dateInTimeZone (service/src/lib/zonedDateTime.ts) in
// the handlers.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const code = execFileSync("git", ["ls-files", "-z", "--", "src", "service/src"], { encoding: "utf8" })
  .split("\0")
  .filter((path) => /\.(ts|tsx)$/.test(path) && !/\.test\.tsx?$/.test(path) && existsSync(path));

const matches = (pattern: RegExp) =>
  code.flatMap((path) =>
    readFileSync(path, "utf8")
      .split("\n")
      .flatMap((line, index) => (pattern.test(line) ? [`${path}:${index + 1}: ${line.trim()}`] : [])),
  );

describe("the business time zone", () => {
  it("is never hard-coded", () => {
    // The sample business file is made-up records of one fixed business: its zone is part of the sample.
    const sample = "service/src/local/sample-business.ts:";
    expect(matches(/Europe\/Athens/).filter((match) => !match.startsWith(sample))).toEqual([]);
  });

  it("is what dates come from, never the UTC calendar day", () => {
    expect(matches(/toISOString\(\)\s*\.\s*(slice\(0,\s*(7|10)\)|substring\(0,\s*(7|10)\)|split\(["']T["']\))/)).toEqual([]);
  });
});
