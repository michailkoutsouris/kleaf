// The environment variables an agent's client sets for the MCP bridge (ADR-0005):
// the grant's token, and another connector folder. The service, the bridge (its C
// reads them from the header service/native/build.ts writes), the shell, the
// window's setup snippet and the tests all use these names. Where the connector
// listens is in desktop/layout.mjs.
export const CONNECTOR_ENV = {
  grant: "KLEAF_GRANT",
  dir: "KLEAF_CONNECTOR_DIR",
} as const;
