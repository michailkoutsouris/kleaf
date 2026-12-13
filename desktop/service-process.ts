// The utility process entry: the local service, the only holder of the data
// key, answering the main process's messages through the desktop adapter.
import { fileURLToPath } from "node:url";

import { createConnector, nativeParts } from "../service/src/local/connector";
import { createProcessAdapter, type ServiceMessage, type ServiceRequest } from "../service/src/local/process-adapter";
import { createLocalService } from "../service/src/local/service";
import { SERVICE_TEST_BUILD_ARG } from "./env";

const service = createLocalService();
// The local connector (off until the main process turns it on) checks peers with the native
// part service/native/build.ts builds beside this bundle (service/build/desktop/service.mjs):
// an addon, loaded from the ASAR archive's unpacked folder by Electron, or on Windows a
// program, which is started from that folder by its real path.
const native = fileURLToPath(new URL(`../native/${process.platform}-${process.arch}/`, import.meta.url)).replace(/\bapp\.asar(?=[\\/])/, "app.asar.unpacked");
const connector = createConnector(service, nativeParts(native));
const handle = createProcessAdapter(service, connector, { testBuild: process.argv.includes(SERVICE_TEST_BUILD_ARG) });

const send = (message: ServiceMessage) => process.parentPort.postMessage(message);

// Every committed change goes to the main process, which tells every window.
service.onChange((change) => send({ change }));

process.parentPort.on("message", async ({ data }) => {
  const { id, request } = data as { id: number; request: ServiceRequest };
  send({ id, reply: await handle(request) });
});
