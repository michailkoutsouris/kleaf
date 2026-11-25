import { flipFuses, FuseVersion } from "@electron/fuses";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { fuseProblems, makeTestBuild, RELEASE_FUSES } from "./fuses";

// A stand-in for an Electron binary: some code bytes around the fuse wire, set
// as Electron 45 ships it (run-as-node, Node options, the inspector and the
// file-protocol privileges on; ASAR integrity and ASAR-only loading off).
const SENTINEL = "dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX";
const STOCK_WIRE = "101100011";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function stockElectron() {
  const dir = await mkdtemp(join(tmpdir(), "korvin-fuses-"));
  folders.push(dir);
  const binary = join(dir, "electron");
  const wire = Buffer.concat([Buffer.from(SENTINEL), Buffer.from([1, STOCK_WIRE.length]), Buffer.from(STOCK_WIRE)]);
  await writeFile(binary, Buffer.concat([Buffer.alloc(4096, 0xcc), wire, Buffer.alloc(4096, 0xcc)]));
  return binary;
}

/** Flips `binary` the way the packaging does. */
const hardened = async (binary: string) => {
  await flipFuses(binary, RELEASE_FUSES);
  return binary;
};

describe("the release fuse check", () => {
  it("fails an Electron binary as it ships, naming every fuse the release must change", async () => {
    expect(await fuseProblems(await stockElectron(), { platform: "darwin" })).toEqual([
      "RunAsNode is on; the release needs it off",
      "EnableNodeOptionsEnvironmentVariable is on; the release needs it off",
      "EnableNodeCliInspectArguments is on; the release needs it off",
      "EnableEmbeddedAsarIntegrityValidation is off; the release needs it on",
      "OnlyLoadAppFromAsar is off; the release needs it on",
    ]);
  });

  it("passes the release configuration on macOS, Windows and Linux", async () => {
    const binary = await hardened(await stockElectron());
    for (const platform of ["darwin", "win32", "linux"] as const) {
      expect(await fuseProblems(binary, { platform }), platform).toEqual([]);
    }
  });

  it("asks for ASAR integrity on macOS and Windows only, where Electron validates it", async () => {
    const binary = await stockElectron();
    await flipFuses(binary, { version: FuseVersion.V1, 0: false, 2: false, 3: false, 5: true });
    expect(await fuseProblems(binary, { platform: "linux" })).toEqual([]);
    expect(await fuseProblems(binary, { platform: "win32" })).toEqual([
      "EnableEmbeddedAsarIntegrityValidation is off; the release needs it on",
    ]);
  });
});

describe("the test build", () => {
  it("differs from the release only in the inspector, which Playwright's launcher needs", async () => {
    const binary = await hardened(await stockElectron());
    await makeTestBuild(binary);

    expect(await fuseProblems(binary, { platform: "darwin" })).toEqual([
      "EnableNodeCliInspectArguments is on; the release needs it off",
    ]);
    expect(await fuseProblems(binary, { platform: "darwin", testBuild: true })).toEqual([]);
  });

  it("is refused when anything but the debugging fuses differs from the release", async () => {
    const binary = await stockElectron();
    await makeTestBuild(binary);
    expect(await fuseProblems(binary, { platform: "linux", testBuild: true })).toEqual([
      "RunAsNode is on; the test build needs it off",
      "EnableNodeOptionsEnvironmentVariable is on; the test build needs it off",
      "OnlyLoadAppFromAsar is off; the test build needs it on",
    ]);
  });
});
