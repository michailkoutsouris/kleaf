// What the main process answers a preload call with, like the API: a status
// and a JSON body; an error's body is { status, code, message }, as an RpcError's.
export type Reply = { status: number; body: unknown; contentType?: string };

export const refuse = (status: number, code: string, message: string): Reply => ({ status, body: { status, code, message } });
