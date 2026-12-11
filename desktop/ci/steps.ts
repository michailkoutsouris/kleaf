// The steps every spike command shares: running programs, waiting, temporary
// folders and the launch check, and where this run keeps its results.
import { execFileSync, spawnSync, type SpawnSyncOptions } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { APP_NAME, BUILD } from "../layout.mjs";
import { MEASUREMENTS } from "./measurements";

export const platform = process.platform;
export const target = `${platform}-${process.arch}`;
export const RELEASE = BUILD.release;
/** The kept install's executable, which `install` writes and the later commands read. */
export const KEPT = join(MEASUREMENTS, `installed-${target}.txt`);

export const run = (command: string, args: string[], options: SpawnSyncOptions = {}) => {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} exited with ${result.status ?? result.signal}`);
  return result;
};
export const sudo = (args: string[]) => run("sudo", args);
export const ps = (script: string) => execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" });

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Checks `done` every `every` ms, at most `tries` times; whether it ended done. */
export async function waitFor(done: () => boolean, { tries = 60, every = 1_000 } = {}) {
  for (let i = 0; i < tries && !done(); i++) await sleep(every);
  return done();
}

/** A new empty folder in the temp folder, named kleaf-<purpose>-…. */
export const tempDir = (purpose: string) => mkdtempSync(join(tmpdir(), `${APP_NAME}-${purpose}-`));

/**
 * Writes a Windows launcher to `file`: it runs the `before` cmd lines and the `start` PowerShell
 * statement, waits `seconds`, exits 3 when no `image` process is running, and otherwise ends them.
 */
export function windowsLaunchCheck(file: string, { before = [], start = "", image, seconds }: { before?: string[]; start?: string; image: string; seconds: number }) {
  const check = `Start-Sleep ${seconds}; if (-not (Get-Process -Name '${image}' -ErrorAction SilentlyContinue)) { exit 3 }; Stop-Process -Name '${image}' -Force`;
  writeFileSync(file, ["@echo off", ...before, `powershell -NoProfile -Command "${start}${check}"`, "exit /b %errorlevel%", ""].join("\r\n"));
}
