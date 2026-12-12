// Reading an attachment from the business file. Windows reach this through
// `GET /api/files/<id>` (http-adapter.ts), which answers with the bytes.
import { readFile } from "../local/files";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler, type RpcTable } from "./types";

const getFile = defineHandler("files.getFile", async ({ db, args }) => {
  const file = await readFile(db, String(args.id));
  if (!file) throw new HttpError(404, "File not found");
  return { mimeType: file.mimeType, data: file.data.toString("base64") };
});

export const fileHandlers = {
  "files.getFile": getFile,
} satisfies RpcTable<LocalRpcHandler>;
