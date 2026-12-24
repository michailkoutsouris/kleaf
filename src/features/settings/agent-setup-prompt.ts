// The setup prompt (Settings > Agents > Set up MCP): one text an agent takes in its chat to
// connect itself to kleaf: the MCP server with the grant's token, how to add and check it, and
// the agent skill. In English, like the skill: the agent reads it, not the person.
import { CONNECTOR_ENV, MCP_SERVER_NAME } from "@/shared/connector";

export function agentSetupPrompt({ config, skill }: { config: string; skill: string }) {
  return `# Connect to kleaf through MCP

kleaf is a business app that runs offline on this computer. Its local MCP server, "${MCP_SERVER_NAME}", lets you read and change the records of the business file open in kleaf, as far as the person who runs kleaf allows.

## 1. Add the MCP server

Add this stdio server to your MCP client's configuration, next to any servers already there, then reload or restart the client:

\`\`\`json
${config}
\`\`\`

- The command takes no arguments. The token is in its environment, as ${CONNECTOR_ENV.grant}.
- Keep the token only in the client's private server configuration. Do not write it anywhere else.
- If you cannot change your own configuration, tell me which file to edit and the exact entry to add.

## 2. Check the connection

kleaf must be open, with its business file unlocked and the local connector on (Settings > Agents). Call business_overview. Tell me in one or two sentences what you may do in kleaf and what needs attention. If the call is refused, do what "next" in the answer says.

## 3. Work with kleaf

If your client supports skills, save the text below as ${MCP_SERVER_NAME}/SKILL.md in your skills folder. Either way, follow it whenever you work with kleaf.

\`\`\`\`markdown
${skill.trim()}
\`\`\`\`
`;
}
