import { describe, expect, it } from "vitest";

import { fileName } from "./file-name";

describe("fileName", () => {
  it("keeps the title as written, in any script", () => {
    expect(fileName("Τιμολόγιο INV-0001", "pdf")).toBe("Τιμολόγιο INV-0001.pdf");
  });

  it("drops the characters a file name can't hold and the spaces they leave", () => {
    expect(fileName(' Repairs: 2026/06 "final"? ', "csv")).toBe("Repairs 2026 06 final.csv");
    expect(fileName("Notes...", "txt")).toBe("Notes.txt");
  });

  it("falls back to kleaf when nothing usable is left", () => {
    expect(fileName("///", "ics")).toBe("kleaf.ics");
  });
});
