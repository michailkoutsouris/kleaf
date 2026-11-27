import { localRpcHandlers, MUTATION_NAMES } from "../src/routes/registry";

// Every mutation handler goes through the fail-closed executor
// (runOrgMutation in src/local/mutations.ts, or runImport, which calls it),
// which owns its idempotency receipt.
const missing: string[] = [];
for (const name of MUTATION_NAMES) {
  const source = String(localRpcHandlers[name]);
  if (!["runOrgMutation", "runImport"].some((marker) => source.includes(marker))) missing.push(name);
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
  `Mutation executor coverage passed (${MUTATION_NAMES.size} RPC mutations).`,
);
