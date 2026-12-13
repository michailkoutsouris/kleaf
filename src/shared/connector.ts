// The local connector's names shared across the service, native bridge, shell
// and window (ADR-0005): the MCP server name and the environment variables an
// agent's client sets for the bridge. Where the connector listens is in
// desktop/layout.mjs.
import { APP_NAME } from "../../desktop/layout.mjs";

/** The MCP server name/key every client snippet, setup prompt and MCP_SERVER_INFO uses. */
export const MCP_SERVER_NAME = APP_NAME;

export const CONNECTOR_ENV = {
  grant: "KLEAF_GRANT",
  dir: "KLEAF_CONNECTOR_DIR",
} as const;
