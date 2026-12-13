// The Sales page's read (pageData.getReportsPageData): its tax by quarter is
// the server's sum of each sale line as the tax engine saved it, over the
// business year, with the quarter read from the sale's business date.
import { describe, expect, it } from "vitest";

import { documentsFile } from "./document-fixture";
import { call } from "./helpers";

describe("the Sales page's tax by quarter", () => {
  it("adds up the saved lines of this business year's sales, one quarter each", async () => {
    const { service, business, sale } = await documentsFile();
    // The business year: today's in the business time zone.
    const year = (await call(service, "pageData.getReportsPageData")).vat.year as number;
    await sale(business, `${year}-02-10`);
    await sale(business, `${year}-03-31`);
    await sale(business, `${year}-04-01`);
    await sale(business, `${year - 1}-12-31`); // last year: in no quarter

    const page = await call(service, "pageData.getReportsPageData");
    const line = page.sales.find((s: any) => s.date === `${year}-02-10`).items[0];
    const [q1, q2, q3] = page.vat.quarters;
    const { currency } = page.sales[0];
    const one = (amount: number) => [{ currency, amount }];
    expect(q1).toMatchObject({ quarter: 1, lines: 2, net: one(line.netAmount * 2), vat: one(line.taxAmount * 2), gross: one(line.lineTotal * 2) });
    expect(q1.days.map((d: any) => d.date)).toEqual([`${year}-02-10`, `${year}-03-31`]);
    expect(q2).toMatchObject({ quarter: 2, lines: 1, gross: one(line.lineTotal) });
    expect(q3).toMatchObject({ lines: 0, gross: [], days: [] });
  });
});
