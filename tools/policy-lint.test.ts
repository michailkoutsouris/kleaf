// @vitest-environment node
// The lint rules that took over from line searches: the business time zone, the
// country presets, and two UI rules. `bun run lint` fails when one comes back.
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();

async function errors(code: string, filePath: string, mentioning: string) {
  const [result] = await eslint.lintText(code, { filePath });
  // The lines that break the rule (a line can break it twice).
  return [...new Set(result.messages.filter((message) => message.message.includes(mentioning)).map((message) => message.line))];
}

describe("the business time zone rule", () => {
  const TIME_ZONE = `export const zone = "Europe/Athens";
export const day = new Date().toISOString().slice(0, 10);
export const month = new Date().toISOString().substring(0, 7);
export const [date] = new Date().toISOString().split("T");
export const stamp = new Date().toISOString();`;

  it("fails on a hard-coded zone and on the UTC day of a timestamp, in the window and the service", async () => {
    for (const path of ["src/features/sales/Example.tsx", "src/shared/example.ts", "service/src/routes/example.ts"]) {
      expect(await errors(TIME_ZONE, path, "time zone")).toEqual([1, 2, 3, 4]);
    }
  });

  it("lets the sample business keep its own zone", async () => {
    expect(await errors(TIME_ZONE, "service/src/local/sample-business.ts", "time zone")).toEqual([]);
  });
});

describe("the country presets rule", () => {
  const BRANCHES = `if (country === "GR") x();
const vat = settings.country !== 'GBR' ? 20 : 0;
switch (code) { case "OTHER": break; }
if (["CY", "MT"].includes(country)) y();
if (prefixes.includes("EL")) z();
const fine = country === preset.country;
setLanguage("el");`;

  it("fails on a branch on a preset's code, its alpha-3 code or its tax-ID prefix, in the window, handlers and shell", async () => {
    for (const path of ["src/components/desktop/Example.tsx", "service/src/routes/example.ts", "desktop/example.ts"]) {
      expect(await errors(BRANCHES, path, "country code")).toEqual([1, 2, 3, 4, 5]);
    }
  });
});

describe("the UI rules", () => {
  it("fails on a raw <kbd>", async () => {
    expect(await errors(`export const K = () => <kbd>Esc</kbd>;`, "src/features/sales/Example.tsx", "<Kbd>")).toEqual([1]);
  });

  it("fails on a footer's primary button that does not say whether Enter presses it", async () => {
    const code = `export const F = () => (
  <FormDialogFooter>
    <Button variant="outline">Cancel</Button>
    <Button>Save</Button>
    <Button type="submit">Save</Button>
  </FormDialogFooter>
);`;
    expect(await errors(code, "src/features/sales/Example.tsx", "FormDialogFooter")).toEqual([4]);
  });
});
