// The desktop adapter: the message handler the Electron shell's utility
// process runs over the local service. The main process sends it the
// renderer's API calls (from the app protocol) and the lifecycle operations
// only the main process may start. The renderer never names a path: `create`,
// `open`, `setBackupFolder` and `restore` take what the person picked in a
// native dialog. The local connector (connector.ts) is off until the main
// process turns it on from the person's setting.
import { RpcError, toRpcError } from "../lib/rpc-error";
import type { CountrySetup } from "./business-settings";
import type { Connector } from "./connector";
import { handleApiRequest, type ApiResponse } from "./http-adapter";
import type { RpcName } from "../../../src/shared/rpc-catalogue";
import type { KeyringSecret, LocalChange, LocalService, UnlockSecret } from "./service";

/** The lifecycle operations only the main process may start, each taking its request's fields. */
function lifecycleOperations(service: LocalService, connector?: Connector) {
  const requireConnector = () => {
    if (!connector) throw new RpcError({ status: 501, code: "CONNECTOR_UNSUPPORTED", message: "The local connector is not available here." });
    return connector;
  };
  return {
    status: async () => {
      const { path, locked, keyringSlot } = service.status();
      return { path, locked, keyringSlot };
    },
    // Registered in test builds only (createProcessAdapter): the database settings, no records and no key,
    // so the packaged app's tests read back what ships.
    connectionSettings: async () => service.status().connections,
    create: (r: { path: string; passphrase: string; setup: CountrySetup }) => service.create(r.path, r.passphrase, r.setup),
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
    checkPassphrase: (r: { passphrase: string }) => service.checkPassphrase(r.passphrase),
    revealKey: (r: { passphrase: string }) => service.revealKey(r.passphrase),
    addKeyringSlot: (r: { passphrase: string }) => service.addKeyringSlot(r.passphrase),
    removeKeyringSlot: () => service.removeKeyringSlot(),
    connectorStatus: async () => ({ on: Boolean(connector?.address()) }),
    connector: async (r: { on: boolean }) => {
      await (r.on ? requireConnector().start() : connector?.stop());
      return { on: Boolean(connector?.address()) };
    },
    /** One RPC by name, as the window would call it: the main process's own reads (Needs attention). */
    rpc: (r: { name: RpcName; args?: unknown }) => service.dispatch(r.name, r.args ?? {}, "desktop"),
  };
}

type Lifecycle = ReturnType<typeof lifecycleOperations>;
type LifecycleOp = keyof Lifecycle;

/**
 * What the main process sends: a lifecycle operation with its fields, or
 * `api`, a request of the window's app protocol (`/api/rpc/<name>`, `/api/files/<id>`).
 */
export type ServiceRequest =
  | { op: "api"; method: string; path: string; body: string }
  | { [Op in LifecycleOp]: { op: Op } & (Parameters<Lifecycle[Op]> extends [infer R] ? R : unknown) }[LifecycleOp];
export type ServiceOp = ServiceRequest["op"];
/** An operation's result: the body of its 200 reply. */
export type ServiceResult<Op extends ServiceOp> = Op extends LifecycleOp ? Awaited<ReturnType<Lifecycle[Op]>> extends infer R ? (R extends void ? null : R) : never : unknown;
/** A refusal: its status and the RpcError's JSON. */
export type ServiceRefusal = { status: number; body: ReturnType<RpcError["toJSON"]> };
/** Every reply is an ApiResponse: a 200's body is the operation's result, any other's a refusal's. */
export type ServiceReply<Op extends ServiceOp> = { status: number; body: ServiceResult<Op>; contentType?: string } | ServiceRefusal;
/** What the utility process posts to the main process: a reply to request `id`, or a committed change. */
export type ServiceMessage = { id: number; reply: ApiResponse } | { change: LocalChange };

/** `testBuild` registers the test-only operations; a release build answers them as unknown. */
export function createProcessAdapter(service: LocalService, connector?: Connector, { testBuild = false } = {}) {
  const { connectionSettings, ...release } = lifecycleOperations(service, connector);
  const lifecycle: Partial<Lifecycle> = testBuild ? { ...release, connectionSettings } : release;
  return async function handle(request: ServiceRequest): Promise<ApiResponse> {
    if (request.op === "api") return handleApiRequest(service, request, "desktop");
    const run = Object.hasOwn(lifecycle, request.op) ? (lifecycle[request.op] as (r: ServiceRequest) => unknown) : undefined;
    if (!run) return { status: 404, body: { status: 404, code: "NOT_FOUND", message: "Unknown operation" } };
    try {
      return { status: 200, body: (await run(request)) ?? null };
    } catch (error) {
      const failure = toRpcError(error, `[desktop] ${request.op}`);
      return { status: failure.status, body: failure.toJSON() };
    }
  };
}
