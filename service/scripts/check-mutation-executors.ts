import { localRpcHandlers } from "../src/routes/registry";
import { isWriteRpc, RPC_NAMES } from "../../src/shared/rpc-catalogue";

const MUTATION_NAMES = RPC_NAMES.filter(isWriteRpc);

// Every mutation handler goes through the fail-closed executor
// (runMutation in src/local/mutations.ts, or runImport, which calls it),
// which owns its idempotency receipt.
const missing: string[] = [];
for (const name of MUTATION_NAMES) {
  const source = String(localRpcHandlers[name]);
  if (!["runMutation", "runImport"].some((marker) => source.includes(marker))) missing.push(name);
}

if (missing.length > 0) {
  throw new Error(
    `Mutation handlers bypass the fail-closed executor:\n${missing
      .sort()
      .map((name) => `- ${name}`)
      .join("\n")}`,
  );
}

console.log(
  `Mutation executor coverage passed (${MUTATION_NAMES.length} RPC mutations).`,
);
