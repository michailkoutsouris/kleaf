// Adapters, agents and the window key on failure codes, so the one list
// (src/shared/errors.ts, which RpcError's type enforces) is named in AGENTS.md.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ERROR_CODES } from "../../src/shared/errors";

const AGENTS = readFileSync(join(__dirname, "../../AGENTS.md"), "utf8");

describe("Failure codes", () => {
  it("are all named in AGENTS.md", () => {
    expect(ERROR_CODES.filter((code) => !AGENTS.includes(`\`${code}\``))).toEqual([]);
  });
});
