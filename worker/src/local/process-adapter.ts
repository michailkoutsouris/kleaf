// The desktop adapter: the message handler the Electron shell's utility
// process runs over the local service. The main process sends it the
// renderer's API calls (from the app protocol) and the lifecycle operations
// only the main process may start. The renderer never names a path: `create`,
// `open`, `setBackupFolder` and `restore` take what the person picked in a
// native dialog. The local connector (connector.ts) is off until the main
// process turns it on from the person's setting.
import { isRpcError, RpcError } from "../lib/rpc-error";
import type { CountrySetup } from "../routes/settings";
import type { Connector } from "./connector";
import { handleApiRequest, type ApiResponse } from "./http-adapter";
import type { KeyringSecret, LocalService, UnlockSecret } from "./service";

export type ServiceRequest =
  | { op: "api"; method: string; path: string; body: string }
  | { op: "status" }
  | { op: "create"; path: string; passphrase: string; setup?: CountrySetup }
  | { op: "open"; path: string }
  | { op: "unlock"; secret: UnlockSecret | KeyringSecret }
  | { op: "lock" }
  | { op: "backupStatus" }
  | { op: "setBackupFolder"; path: string }
  | { op: "backUp" }
  | { op: "restore"; backupPath: string; secret: UnlockSecret; path: string }
  | { op: "changePassphrase"; current: UnlockSecret; newPassphrase: string }
  | { op: "reissueRecoveryKey"; passphrase: string }
  | { op: "confirmRecoveryKey"; recoveryKey: string }
  | { op: "revealKey"; passphrase: string }
  | { op: "addKeyringSlot"; passphrase: string }
  | { op: "removeKeyringSlot" }
  | { op: "connectorStatus" }
  | { op: "connector"; on: boolean };

export function createProcessAdapter(service: LocalService, connector?: Connector) {
  const requireConnector = () => {
    if (!connector) throw new RpcError({ status: 501, code: "CONNECTOR_UNSUPPORTED", message: "The local connector is not available here." });
    return connector;
  };
  const lifecycle = {
    // The database settings (no records, no key) let the packaged app's tests read back what ships.
    status: async () => {
      const { path, locked, connections, keyringSlot } = service.status();
      return { path, locked, connections, keyringSlot };
    },
    create: (r: { path: string; passphrase: string; setup?: CountrySetup }) => service.create(r.path, r.passphrase, r.setup),
    open: (r: { path: string }) => service.open(r.path),
    unlock: (r: { secret: UnlockSecret | KeyringSecret }) => service.unlock(r.secret),
    lock: () => service.lock(),
    backupStatus: async () => service.status().backup,
    setBackupFolder: (r: { path: string }) => service.setBackupFolder(r.path),
    backUp: () => service.backUp(),
    restore: (r: { backupPath: string; secret: UnlockSecret; path: string }) =>
      service.restore(r.backupPath, r.secret, r.path),
    changePassphrase: (r: { current: UnlockSecret; newPassphrase: string }) =>
      service.changePassphrase(r.current, r.newPassphrase),
    reissueRecoveryKey: (r: { passphrase: string }) => service.reissueRecoveryKey(r.passphrase),
    confirmRecoveryKey: (r: { recoveryKey: string }) => service.confirmRecoveryKey(r.recoveryKey),
    revealKey: (r: { passphrase: string }) => service.revealKey(r.passphrase),
    addKeyringSlot: (r: { passphrase: string }) => service.addKeyringSlot(r.passphrase),
    removeKeyringSlot: () => service.removeKeyringSlot(),
    connectorStatus: async () => ({ on: Boolean(connector?.address()) }),
    connector: async (r: { on: boolean }) => {
      await (r.on ? requireConnector().start() : connector?.stop());
      return { on: Boolean(connector?.address()) };
    },
  };

  return async function handle(request: ServiceRequest): Promise<ApiResponse> {
    if (request.op === "api") return handleApiRequest(service, request, "desktop");
    const run = Object.hasOwn(lifecycle, request.op) ? lifecycle[request.op as keyof typeof lifecycle] : undefined;
    if (!run) return { status: 404, body: { status: 404, code: "NOT_FOUND", message: "Unknown operation" } };
    try {
      return { status: 200, body: (await run(request as never)) ?? null };
    } catch (error) {
      if (isRpcError(error)) return { status: error.status, body: error.toJSON() };
      console.error(`[desktop] ${request.op} failed:`, error);
      return {
        status: 500,
        body: { status: 500, code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." },
      };
    }
  };
}
