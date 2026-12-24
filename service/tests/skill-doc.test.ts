// The shipped agent skill (skills/kleaf/SKILL.md) states the grant's areas,
// limits and tools in prose; this keeps that prose in step with the code.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { AGENT_AREAS } from "../../src/shared/agent-access";
import { AGENT_ROW_CAP } from "../src/local/agent-records";
import { AGENT_TOOLS } from "../src/local/agent-tools";
import { AGENT_CALLS_PER_MINUTE } from "../src/local/agents";

const skill = readFileSync(join(__dirname, "../../skills/kleaf/SKILL.md"), "utf8");

describe("the kleaf skill", () => {
  it("names every agent area, the row cap, the call rate and every tool", () => {
    for (const area of AGENT_AREAS) expect(skill).toContain(area);
    expect(skill).toContain(`at most ${AGENT_ROW_CAP} rows`);
    expect(skill).toContain(`at most ${AGENT_CALLS_PER_MINUTE} calls`);
    for (const tool of AGENT_TOOLS) expect(skill).toContain(tool.name);
  });
});
