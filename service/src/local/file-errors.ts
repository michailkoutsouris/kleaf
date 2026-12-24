// Coded failures for a business file that can't be opened, shared by the
// database, its key envelope and the upgrade check without pulling in the
// migration runner.
import { RpcError } from "../lib/rpc-error";

/** The one message for a business file (or its key envelope) from a newer version. */
export const TOO_NEW_MESSAGE = "This business file was made by a newer version of kleaf. Update kleaf to open it.";

/** A business file in an earlier version's format, which this one has no upgrade for. */
export const businessFileTooOld = (details?: { schemaVersion: number }) =>
  new RpcError({
    status: 422,
    code: "BUSINESS_FILE_TOO_OLD",
    message:
      "This business file was made by an earlier version of kleaf, in a format this version can't open. Open it with the version that made it.",
    details,
  });

/** A business file whose database or key envelope can't be read: its backup is the way back. */
export const businessFileDamaged = (cause?: unknown) =>
  new RpcError({
    status: 422,
    code: "BUSINESS_FILE_DAMAGED",
    message: "This business file is damaged and can't be opened. Restore your latest backup of it to keep working.",
    cause,
  });
