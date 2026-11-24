export { SyncHub } from "../src/durable/SyncHub";

export default {
  fetch() {
    return new Response("Not found", { status: 404 });
  },
};
