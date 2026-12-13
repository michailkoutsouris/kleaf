import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PAPER } from "@/components/documents/paper";

describe("PAPER", () => {
  it("prints with the app's light accent token", () => {
    const css = readFileSync(`${process.cwd()}/src/index.css`, "utf8");
    const token = css.match(/--accent:\s*([^;]+);/)?.[1].trim().split(/\s+/);
    expect(token).toBeDefined();
    expect(PAPER.accent).toBe(`hsl(${token!.join(", ")})`);
  });
});
