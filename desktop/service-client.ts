// The local service in a Node utility process (desktop/service-process.ts),
// the only holder of the data key. The main process talks to it through
// `call`, typed by the service's own contract (process-adapter.ts): each
// operation's fields and its result.
import { utilityProcess, type UtilityProcess } from "electron";

import type { ApiResponse } from "../service/src/local/http-adapter";
import type { ServiceMessage } from "../service/src/local/process-adapter";
import type { LocalChange } from "../service/src/local/service";
import { SERVICE_TEST_BUILD_ARG } from "./env";
import { refuse, type ServiceCall } from "./reply";

export function createServiceClient({
  entry,
  testBuild,
  changed,
  stopped,
}: {
  /** The service bundle's path. */
  entry: string;
  /** A test build: the service answers its test-only operations too. */
  testBuild: boolean;
  /** A change the service committed. */
  changed(change: LocalChange): void;
  /** The process exited: the key went with it. */
  stopped(): void;
}) {
  let child: UtilityProcess | null = null;
  /** The local connector setting (off by default): a restarted service process turns it on again. */
  let connectorOn = false;
  let nextId = 0;
  const pending = new Map<number, (reply: ApiResponse) => void>();

  function start() {
    const forked = utilityProcess.fork(entry, testBuild ? [SERVICE_TEST_BUILD_ARG] : [], { serviceName: "kleaf local service" });
    forked.on("message", (message: ServiceMessage) => {
      if ("change" in message) return changed(message.change);
      pending.get(message.id)?.(message.reply);
      pending.delete(message.id);
    });
    forked.on("exit", () => {
      if (child !== forked) return;
      child = null;
      for (const settle of pending.values()) settle(refuse(503, "SERVICE_STOPPED", "Please try again."));
      pending.clear();
      stopped();
    });
    child = forked;
    if (connectorOn) void call({ op: "connector", on: true }).then(reportConnectorFailure);
  }

  function reportConnectorFailure(reply: ApiResponse) {
    if (reply.status !== 200) console.error("[desktop] the local connector could not start:", reply.body);
  }

  const call: ServiceCall = (request) => {
    if (!child) start();
    const id = ++nextId;
    return new Promise((settle) => {
      pending.set(id, settle as (reply: ApiResponse) => void);
      child!.postMessage({ id, request });
    });
  };

  return {
    start,
    call,
    running: () => child !== null,
    /** The connector setting a restarted process applies. */
    setConnectorOn(on: boolean) {
      connectorOn = on;
    },
  };
}
