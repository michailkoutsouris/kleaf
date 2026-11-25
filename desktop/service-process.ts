// The utility process entry: the local service, the only holder of the data
// key, answering the main process's messages through the desktop adapter.
import { fileURLToPath } from "node:url";

import { createConnector, nativePeerUid } from "../worker/src/local/connector";
import { createProcessAdapter } from "../worker/src/local/process-adapter";
import { createLocalService } from "../worker/src/local/service";

const service = createLocalService();
// The local connector (off until the main process turns it on) checks peers with the
// addon worker/native/build.ts builds beside this bundle (worker/build/desktop/service.mjs).
// Windows has no connector until its named pipe and peer checks land (#60).
let peerUid: ((fd: number) => number) | undefined;
const connector =
  process.platform === "win32"
    ? undefined
    : createConnector(service, {
        peerUid: (fd) =>
          (peerUid ??= nativePeerUid(fileURLToPath(new URL(`../native/${process.platform}-${process.arch}/`, import.meta.url))))(fd),
      });
const handle = createProcessAdapter(service, connector);

// Every committed change goes to the main process, which tells every window.
service.onChange((change) => process.parentPort.postMessage({ change }));

process.parentPort.on("message", async ({ data }) => {
  const { id, request } = data;
  process.parentPort.postMessage({ id, reply: await handle(request) });
});
