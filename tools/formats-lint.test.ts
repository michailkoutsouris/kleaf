// @vitest-environment node
// The lint rule that keeps every date, time, number and amount format in
// src/lib/formats.ts: `bun run lint` (and so CI) fails when one comes back.
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();

async function formatErrors(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((message) => message.message.includes("src/lib/formats.ts"));
}

const REINTRODUCED = {
  "a hard-coded locale": `export const money = (v: number, c: string) => formatMoney(v, c, { locale: "el-GR" });`,
  "a built number formatter": `export const n = new Intl.NumberFormat(undefined).format(1);`,
  "a built date formatter": `export const d = Intl.DateTimeFormat("en", { month: "long" }).format(new Date());`,
  "a toLocaleString call": `export const n = (1234).toLocaleString();`,
  "a toLocaleDateString call": `export const d = new Date().toLocaleDateString();`,
  "a date-fns locale": `import { el } from "date-fns/locale";\nexport const l = el;`,
  "a date-fns display format": `import { format } from "date-fns";\nexport const d = format(new Date(), "dd/MM/yyyy");`,
};

describe("the formats lint rule", () => {
  for (const [what, code] of Object.entries(REINTRODUCED)) {
    it(`fails on ${what} in a page or a shared UI primitive`, async () => {
      expect(await formatErrors(code, "src/features/sales/Example.tsx")).not.toEqual([]);
      expect(await formatErrors(code, "src/components/ui/example.tsx")).not.toEqual([]);
    });
  }

  it("allows the formats helper its formatters, and machine dates from date-fns anywhere", async () => {
    expect(await formatErrors(REINTRODUCED["a built number formatter"], "src/lib/formats.ts")).toEqual([]);
    expect(
      await formatErrors(
        `import { formatISO } from "date-fns";\nexport const key = formatISO(new Date(), { representation: "date" });`,
        "src/features/sales/Example.tsx",
      ),
    ).toEqual([]);
  });
});
