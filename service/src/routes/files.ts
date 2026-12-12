// Reading an attachment from the business file. Windows reach this through
// `GET /api/files/<id>` (http-adapter.ts), which answers with the bytes.
import { readFile } from "../local/files";
import { defineHandler, type LocalRpcHandler, type RpcTable } from "./types";
import { recordNotFound } from "../local/entity-store";

const getFile = defineHandler("files.getFile", async ({ db, args }) => {
  const file = await readFile(db, String(args.id));
  if (!file) throw recordNotFound("file");
  return { mimeType: file.mimeType, data: file.data.toString("base64") };
});

export const fileHandlers = {
  "files.getFile": getFile,
} satisfies RpcTable<LocalRpcHandler>;
