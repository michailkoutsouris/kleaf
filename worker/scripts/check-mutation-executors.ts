import { adminHandlers, adminMutations } from "../src/routes/admin";
import {
  localRpcHandlers,
  MUTATION_NAMES,
  rpcHandlers,
} from "../src/routes/registry";

// These handlers deliberately coordinate a provider between two short
// transactions. Their implementations are covered by the external-intent
// tests/registry; sending a provider request inside runOrgMutation is forbidden.
const EXTERNAL_INTENT_MUTATIONS = new Set([
  "accountant.emailExport",
  "billing.cancelSubscription",
  "billing.createCheckout",
  "billing.createPortalSession",
  "billing.createTopUp",
  "mydata.cancelInvoice",
  "mydata.submitInvoice",
  "receivables.sendReminder",
  "schedules.runNow",
]);

const EXECUTOR_MARKERS = [
  "runOrgMutation",
  "runUserMutation",
  "runOrgRawMutation",
];

const missing: string[] = [];
for (const name of MUTATION_NAMES) {
  if (EXTERNAL_INTENT_MUTATIONS.has(name)) continue;
  const source = String(rpcHandlers[name] ?? localRpcHandlers[name]);
  if (!EXECUTOR_MARKERS.some((marker) => source.includes(marker))) {
    missing.push(name);
  }
}

for (const name of adminMutations) {
  const source = String(adminHandlers[name]);
  if (!EXECUTOR_MARKERS.some((marker) => source.includes(marker))) {
    missing.push(name);
  }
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
  `Mutation executor coverage passed (${MUTATION_NAMES.size} RPC + ${adminMutations.length} admin mutations).`,
);
