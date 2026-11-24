// The utility process entry: the local service, the only holder of the data
// key, answering the main process's messages through the desktop adapter.
import { createProcessAdapter } from "../worker/src/local/process-adapter";
import { createLocalService } from "../worker/src/local/service";

const handle = createProcessAdapter(createLocalService());

process.parentPort.on("message", async ({ data }) => {
  const { id, request } = data;
  process.parentPort.postMessage({ id, reply: await handle(request) });
});
