// The local service for a window test: `fetch` answers each `/api/rpc/<name>`
// call from `answers`, typed by the RPC catalogue, and remembers what the window
// sent. A call with no answer gets an empty list, which reads as "nothing yet",
// and an edit that names no version is refused, as the service refuses it.
//   const service = serveRpc({ "crm.listLeads": [lead], "crm.upsertLead": (args) => ({ ...lead, ...args }) });
//   expect(service.sent("crm.upsertLead")).toEqual([expect.objectContaining({ title: "Fleet" })]);
import { waitFor } from "@testing-library/react";
import { vi } from "vitest";

import type { RpcArgs, RpcName, RpcResult } from "@/lib/rpc-api";
import type { ErrorBodyFor, ErrorCode } from "@/shared/errors";

/** A test's stand-in for what an RPC returns: any part of it. */
type Fixture<T> = T extends readonly (infer Item)[] ? Fixture<Item>[] : T extends object ? { [K in keyof T]?: Fixture<T[K]> } : T;

/** What the window sent: the RPC's arguments, and its clientMutationId on a write. */
export type SentArgs<N extends RpcName> = RpcArgs<N> & { clientMutationId?: string } & Record<string, unknown>;

/** Any part of what the RPC `name` returns, for a test that keeps its answer in a variable. */
export type RpcFixture<N extends RpcName> = Fixture<RpcResult<N>>;

type Answer<N extends RpcName> = RpcFixture<N> | Response;
/** An RPC's answer: a fixed value, or one worked out from the call (a Response for a refusal). */
type RpcAnswer<N extends RpcName> = Answer<N> | ((args: SentArgs<N>) => Answer<N> | Promise<Answer<N>>);
export type RpcAnswers = { [N in RpcName]?: RpcAnswer<N> };

/** The service refusing a call, as rpc-client reads it (src/shared/errors.ts). */
export const refusal = <C extends ErrorCode>(
  code: C,
  message: string,
  status = 400,
  extra: Partial<Omit<ErrorBodyFor<C>, "code" | "message" | "status">> = {},
) => Response.json({ code, message, ...extra }, { status });

/** The service refuses an edit, or a source closed by its document, that names no version, so a window that forgets it fails its test too. */
const editsWithoutVersion = (name: RpcName, args: Record<string, unknown>) =>
  /\.(upsert|save|create(RepairOrder|Vehicle\w+)Invoice)/.test(name) && Boolean(args.id) && args.expectedVersion == null;

const nameOf = (url: unknown) => String(url).replace(/^\/api\/rpc\//, "") as RpcName;

/** Stubs `fetch` with the local service answering `answers` (vitest unstubs it after each test). */
export function serveRpc(answers: RpcAnswers = {}) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const name = nameOf(url);
    const args = JSON.parse(String(init?.body ?? "{}")) as SentArgs<typeof name>;
    if (editsWithoutVersion(name, args)) return refusal("VERSION_CONFLICT", "Changing a record takes the version it was read at (expectedVersion).", 409);
    const answer = answers[name] as RpcAnswer<typeof name> | undefined;
    const value = typeof answer === "function" ? await answer(args) : (answer ?? []);
    // A fixed Response answers every call: each gets a copy, since a body reads once.
    return value instanceof Response ? value.clone() : Response.json(value ?? null);
  });
  vi.stubGlobal("fetch", fetchMock);

  /** Every call's arguments to `name`, oldest first. */
  const sent = <N extends RpcName>(name: N): SentArgs<N>[] =>
    fetchMock.mock.calls.filter(([url]) => nameOf(url) === name).map(([, init]) => JSON.parse(String(init?.body ?? "{}")) as SentArgs<N>);

  return {
    fetch: fetchMock,
    sent,
    /** The first call's arguments to `name`, once it has been sent. */
    firstSent: <N extends RpcName>(name: N) =>
      waitFor(() => {
        const [args] = sent(name);
        if (!args) throw new Error(`${name} not sent yet`);
        return args;
      }),
    /** The RPC names called, in order. */
    calls: () => fetchMock.mock.calls.map(([url]) => nameOf(url)),
    /** Changes (or adds) answers from here on, e.g. a list after a save. */
    answer: (more: RpcAnswers) => Object.assign(answers, more),
  };
}
