// RPC reference object. Accessing `api.<module>.<function>` returns the dotted
// RPC name (e.g. "customers.listCustomers"), which the HTTP transport
// (rpc-client.ts) POSTs to `/api/rpc/<name>`, which the desktop shell hands to the local service.

type RpcModule = Record<string, string>;

export const api: Record<string, RpcModule> = new Proxy(
  {},
  {
    get: (_target, moduleName) =>
      new Proxy(
        {},
        { get: (_t, fnName) => `${String(moduleName)}.${String(fnName)}` },
      ),
  },
) as Record<string, RpcModule>;

export type RpcReference = string;
