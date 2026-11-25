// @vitest-environment node
// One business currency per business file: every amount on screen, on a PDF or
// in a saved record takes it (or its record's own currency), so no UI or handler
// code names the euro. The euro lives only in the country preset data
// (data/country-presets.json). CI runs this with the frontend suite, so a euro
// sign, an "EUR" literal or a euro icon that comes back fails the build.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const EURO_CODE = /€|\\u20ac|&euro;|\bEUR\b|CurrencyEur/i;
const EURO_WORD = /\beuros?\b|ευρώ/i;

// The EPC QR code (EPC069-12, a SEPA credit transfer) carries euro amounts only:
// this one line names the euro because the payment standard does, and the QR is
// offered only for documents already in that currency.
const STANDARD_REQUIRES_EURO = new Set(['src/lib/payment-qr.ts: const EPC_CURRENCY = "EUR";']);

const isCode = (path: string) =>
  /^((src|worker\/src|desktop|public)\/.*\.(tsx?|m?js|cjs|css|html)|index\.html)$/.test(path) &&
  !/\.test\.tsx?$|^desktop\/e2e\/|^worker\/tests\//.test(path);

const tracked = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
  .split("\0")
  .filter((path) => path && existsSync(path) && isCode(path));

describe("the business currency", () => {
  it("is the only currency UI and handler code names: no euro sign, EUR literal or euro icon", () => {
    const found = tracked.flatMap((path) =>
      readFileSync(path, "utf8")
        .split("\n")
        .map((line, index) => ({ at: `${path}:${index + 1}`, line: line.trim() }))
        .filter(({ line }) => (EURO_CODE.test(line) || EURO_WORD.test(line)) && !STANDARD_REQUIRES_EURO.has(`${path}: ${line}`))
        .map(({ at, line }) => `${at}  ${line}`),
    );

    expect(found).toEqual([]);
  });

  it("covers the UI, the handlers and the desktop shell", () => {
    expect(tracked).toEqual(
      expect.arrayContaining(["src/shared/currency.ts", "worker/src/routes/settings.ts", "desktop/main.ts", "src/lib/translations/en.ts"]),
    );
    expect(tracked.filter((path) => path.includes(".test.") || path.startsWith("desktop/e2e/"))).toEqual([]);
  });
});
