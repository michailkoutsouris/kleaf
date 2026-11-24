// Reading an attachment from the business file. Windows reach this through
// `GET /api/files/<id>` (http-adapter.ts), which answers with the bytes.
import { readFile } from "../local/files";
import { HttpError } from "../session";
import type { LocalRpcHandler } from "./types";

const getFile: LocalRpcHandler = async ({ db, session, args }) => {
  const file = await readFile(db, session.organizationId, String(args.id));
  if (!file) throw new HttpError(404, "File not found");
  return { mimeType: file.mimeType, data: file.data.toString("base64") };
};

export const fileHandlers: Record<string, LocalRpcHandler> = {
  "files.getFile": getFile,
};
