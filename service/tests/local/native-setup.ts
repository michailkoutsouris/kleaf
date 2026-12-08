// Builds the shipped bridge (kleaf-mcp) and the connector's native peer check for
// this computer once, before the Seam 2 harness starts them. On Windows it also
// builds the pipe program the tests use to reach that check (agent-pipe-open.exe).
import { buildNative } from "../../native/build";

export default function setup() {
  buildNative({ testParts: true });
}
