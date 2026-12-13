import { describe, expect, it } from "vitest";

import skill from "../../../skills/kleaf/SKILL.md?raw";
import { agentSetupPrompt } from "./agent-setup-prompt";

describe("the setup prompt", () => {
  it("holds the server with its token, how to check the connection, and the whole skill", () => {
    const config = JSON.stringify({ mcpServers: { kleaf: { command: "/Applications/kleaf.app/kleaf-mcp", args: [], env: { KLEAF_GRANT: "kleaf_secret" } } } }, null, 2);
    const prompt = agentSetupPrompt({ config, skill });
    expect(prompt).toContain(config);
    expect(prompt).toContain("kleaf_secret");
    expect(prompt).toContain("list_operations, then search_catalog");
    expect(prompt).toContain(skill.trim());
    // The skill sits in its own fence, which none of its lines can close.
    expect(skill).not.toContain("````");
  });
});
