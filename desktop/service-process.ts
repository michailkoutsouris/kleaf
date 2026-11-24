// The utility process entry: the local service, the only holder of the data
// key, answering the main process's messages through the desktop adapter.
import { createProcessAdapter } from "../worker/src/local/process-adapter";
import { createLocalService } from "../worker/src/local/service";

const service = createLocalService();
const handle = createProcessAdapter(service);

// Every committed change goes to the main process, which tells every window.
service.onChange((change) => process.parentPort.postMessage({ change }));

process.parentPort.on("message", async ({ data }) => {
  const { id, request } = data;
  process.parentPort.postMessage({ id, reply: await handle(request) });
});
