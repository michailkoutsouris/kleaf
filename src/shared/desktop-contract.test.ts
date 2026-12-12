import { describe, expect, it } from "vitest";

import { ariaShortcut, platformOf } from "./desktop-contract";

describe("ariaShortcut", () => {
  it("names the platform's own modifier: Meta on macOS, Control elsewhere", () => {
    expect(ariaShortcut("lock", platformOf("darwin"))).toBe("Meta+L");
    expect(ariaShortcut("lock", platformOf("win32"))).toBe("Control+L");
    expect(ariaShortcut("lock", platformOf("linux"))).toBe("Control+L");
  });
});
