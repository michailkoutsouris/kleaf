// @vitest-environment node
import { BitArray, Code128Reader } from "@zxing/library";
import { describe, expect, it } from "vitest";

import "@/test/pdf-fonts";
import { renderDocumentPdf } from "@/components/documents/DocumentPdf";
import { LABEL, PAPER_STYLES } from "@/components/documents/paper";
import { pdfText } from "@/test/pdf-text";
import { labelDocument, labelProblem } from "./label-document";

const label = (barcode: string, copies = 1, price?: string, name = "Bolt M8") => labelDocument({ name, barcode }, { price, copies });

/** The label's row of dots on a 203 dpi printer (8 to the millimetre), as the bars' path fills it. */
const dots = (bars: string) => {
  const row = new BitArray(400);
  const perUnit = 400 / LABEL.bars.width;
  for (const [, x, width] of bars.matchAll(/M([\d.]+) 0h(\d+)v45h-\2z/g)) {
    const [from, to] = [Number(x) * perUnit, (Number(x) + Number(width)) * perUnit];
    expect([from, to].every(Number.isInteger)).toBe(true);
    for (let dot = from; dot < to; dot += 1) row.set(dot);
  }
  return row;
};

describe("an item's label", () => {
  it.each(["212345678901", "5201234567890", "96385074", "BOLT-8/26", "12345678901234567890123456"])("has bars a 203 dpi printer prints dot for dot, and a scanner reads: %s", (barcode) => {
    expect(labelProblem(barcode)).toBeNull();
    const row = dots(label(barcode).bars);
    expect(new Code128Reader().decodeRow(0, row).getText()).toBe(barcode);
    // The narrowest bar is two dots, and ten times that stays clear on each side.
    const first = row.getNextSet(0);
    expect(row.getNextUnset(first) - first).toBe(4);
    expect(first).toBeGreaterThanOrEqual(20);
    expect(row.getNextSet(380)).toBe(400);
  });

  it("is refused, with the reason, without a barcode or with one that bars or the label cannot hold", () => {
    expect(labelProblem(undefined)).toMatch(/has no barcode yet/);
    expect(labelProblem("ΚΩΔ-1")).toMatch(/characters that bars cannot hold/);
    expect(labelProblem("A".repeat(13))).toBeNull();
    expect(labelProblem("A".repeat(14))).toMatch(/too long for a 50 mm label/);
  });

  it("prints one page a copy, of the label's size, with the name, the price and the digits", async () => {
    const long = "Φίλτρο λαδιού για κινητήρες diesel δύο λίτρων, με φλάντζα και τάπα αποστράγγισης, συσκευασία δέκα τεμαχίων";
    const pdf = Buffer.from(await (await renderDocumentPdf(label("212345678901", 3, "€2.50", long))).arrayBuffer());
    const boxes = [...pdf.toString("latin1").matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(([, ...size]) => size.map(Number));
    expect(boxes).toHaveLength(3);
    // 50 x 30 mm in points.
    for (const [width, height] of boxes) expect([width!.toFixed(1), height!.toFixed(1)]).toEqual(["141.7", "85.0"]);
    const { text, missing } = pdfText(pdf);
    expect(missing).toBe(0);
    expect(text.match(/212345678901/g)).toHaveLength(3);
    expect(text.match(/€2\.50/g)).toHaveLength(3);
    expect(text).toContain("Φίλτρο");
  }, 60_000);

  it("keeps its parts inside the label", () => {
    const { labelPage, labelName, labelPrice, labelBars, labelCode } = PAPER_STYLES;
    const height = labelPage.paddingTop + labelName.height + labelPrice.height + labelBars.height + labelCode.marginTop + labelCode.fontSize * labelCode.lineHeight;
    expect(height).toBeLessThan(labelPage.height);
    expect(labelPage.height).toBeLessThan(LABEL.height);
  });
});
