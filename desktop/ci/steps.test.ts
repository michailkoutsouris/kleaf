// @vitest-environment node
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { waitFor, windowsLaunchCheck } from "./steps";

describe("the spike's shared steps", () => {
  it("waits until done, or gives up after its tries", async () => {
    let calls = 0;
    expect(await waitFor(() => ++calls >= 3, { every: 1 })).toBe(true);
    expect(await waitFor(() => false, { tries: 2, every: 1 })).toBe(false);
  });

  it("writes a cmd launcher that ends the app, or exits 3 when it is not running", () => {
    const file = join(mkdtempSync(join(tmpdir(), "kleaf-steps-")), "launch.cmd");
    windowsLaunchCheck(file, { before: ['start "" "C:\\kleaf.exe"'], image: "kleaf", seconds: 20 });
    expect(readFileSync(file, "utf8")).toBe(
      '@echo off\r\nstart "" "C:\\kleaf.exe"\r\npowershell -NoProfile -Command "Start-Sleep 20; if (-not (Get-Process -Name \'kleaf\' -ErrorAction SilentlyContinue)) { exit 3 }; Stop-Process -Name \'kleaf\' -Force"\r\nexit /b %errorlevel%\r\n',
    );
  });
});
