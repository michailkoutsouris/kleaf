// Builds the shipped bridge (lmk-mcp) and the peer-check addon for this
// computer once, before the Seam 2 harness starts them.
import { buildNative } from "../../native/build";

export default function setup() {
  if (process.platform !== "win32") buildNative();
}
