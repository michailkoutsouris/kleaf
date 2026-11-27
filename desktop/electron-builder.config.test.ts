import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import config from "./electron-builder.config";

describe("the installers electron-builder writes", () => {
  it("ship only NSIS on Windows, so every Windows copy updates itself (SPE-24)", () => {
    expect(config.win?.target).toEqual(["nsis"]);
    expect(Object.keys(config).filter((key) => /msi/i.test(key))).toEqual([]);
  });

  it("keep the NSIS installer's Open in LM Korvin verb for .korvin folders (story 18)", () => {
    expect(config.nsis?.include).toBe("desktop/resources/installer.nsh");
    const nsh = readFileSync(config.nsis!.include as string, "utf8");
    expect(nsh).toContain('"Software\\Classes\\Directory\\shell\\LMKorvin.Open" "AppliesTo" \'System.FileName:"*.korvin"\'');
    expect(nsh).toMatch(/!macro customUnInstall\s+DeleteRegKey SHELL_CONTEXT "Software\\Classes\\Directory\\shell\\LMKorvin.Open"/);
  });
});
