import { describe, expect, it } from "vitest";

import { cn } from "@/lib/utils";

describe("cn", () => {
  it("keeps the theme's own size, edge and shadow utilities beside colours", () => {
    expect(cn("text-control", "text-destructive-foreground")).toBe("text-control text-destructive-foreground");
    expect(cn("border-hairline", "border-border")).toBe("border-hairline border-border");
    expect(cn("shadow-action", "shadow-none")).toBe("shadow-none");
    expect(cn("text-sm", "text-control")).toBe("text-control");
    expect(cn("tracking-body", "tracking-heading")).toBe("tracking-heading");
  });
});
