import { describe, expect, it } from "vitest";

import {
  escapeHtml,
  sanitizeDate,
  sanitizeEmail,
  sanitizeNumber,
  sanitizePhone,
  sanitizeTaxId,
  sanitizeText,
} from "@/lib/sanitize";

describe("sanitizeText", () => {
  it("removes tags and dangerous javascript fragments", () => {
    const result = sanitizeText(
      "  <img src=x onerror=alert(1)>javascript:alert(1)Hello<script>bad()</script>  ",
    );

    expect(result).toContain("Hello");
    expect(result).toBe(result.trim());
    expect(result).not.toContain("<");
    expect(result).not.toContain(">");
    expect(result.toLowerCase()).not.toContain("javascript:");
    expect(result.toLowerCase()).not.toContain("onerror=");
  });

  it("trims and limits max length", () => {
    expect(sanitizeText("  abcdef  ", 3)).toBe("abc");
  });

  it("strips null bytes", () => {
    expect(sanitizeText("ab\0cd\0ef")).toBe("abcdef");
  });
});

describe("sanitizeEmail", () => {
  it("normalizes case and strips dangerous content", () => {
    const result = sanitizeEmail("  USER@Example.COM<script>alert(1)</script>  ");

    expect(result).toContain("user@example.com");
    expect(result).not.toContain("<");
    expect(result).not.toContain(">");
    expect(result).not.toContain("javascript:");
  });

  it("enforces RFC-like max length", () => {
    const local = "a".repeat(300);
    const result = sanitizeEmail(`${local}@example.com`);

    expect(result.length).toBe(254);
  });
});

describe("sanitizeNumber", () => {
  it("rounds numeric input to two decimals", () => {
    expect(sanitizeNumber("12.345")).toBe(12.35);
  });

  it("returns 0 for non-numeric values", () => {
    expect(sanitizeNumber("not-a-number")).toBe(0);
  });
});

describe("sanitizePhone", () => {
  it("keeps only digits and enforces max length", () => {
    expect(sanitizePhone("(+30) 210-123-4567 ext 999")).toBe("302101234567999");
  });
});

describe("sanitizeDate", () => {
  it("keeps valid ISO dates and rejects invalid formats", () => {
    expect(sanitizeDate("2026-03-18")).toBe("2026-03-18");
    expect(sanitizeDate("18/03/2026")).toBe("");
  });
});

describe("sanitizeTaxId", () => {
  it("uppercases and removes separators", () => {
    expect(sanitizeTaxId(" el 123-456/789.01 ")).toBe("EL12345678901");
  });
});

describe("escapeHtml", () => {
  it("escapes the expected html entities", () => {
    expect(escapeHtml(`5 > 3 & "x" 'y' < z`)).toBe(
      "5 &gt; 3 &amp; &quot;x&quot; &#039;y&#039; &lt; z",
    );
  });
});
