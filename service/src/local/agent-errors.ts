// What an agent is told when a call does not go through: one shape for every failure, whoever
// answers it (a tool, the local service, or the bridge while the app can't be reached). It says
// what happened (`code`, `message`), why (`reason`), what to do now (`next`) and whether the call
// is worth sending again (`retry`), so an agent never has to guess from a sentence. The window
// words its own failures (src/lib/errors.ts); this is only for agents, in English.
import type { ErrorCode, NotAllowedDetails } from "../../../src/shared/errors";
import { rpcEntry } from "../../../src/shared/rpc-catalogue";
import { isRpcError, RpcError } from "../lib/rpc-error";
import { STATUS_OPERATIONS } from "./agent-operations";

/**
 * Whether the call is worth sending again: once what `next` names is fixed, after a wait, only
 * once the person has done something in kleaf, or not at all.
 */
type AgentRetry = "after_fixing" | "after_waiting" | "after_person" | "never";

/** The codes only an agent sees, beside the service's own (src/shared/errors.ts). */
type AgentErrorCode = ErrorCode | "BUSINESS_RULE" | "OTHER_USER" | "OTHER_SESSION";

export interface AgentFailure {
  error: {
    code: AgentErrorCode;
    /** What happened, in one sentence. */
    message: string;
    /** Why kleaf answers this way. */
    reason: string;
    /** What the agent does now. */
    next: string;
    retry: AgentRetry;
    retryAfterSeconds?: number;
    /** The operation the call named, when it named one. */
    operation?: string;
    details?: unknown;
  };
}

const PERSON = "Tell the person";

/** What the call that failed was about: the failure's words name its operation and record. */
export interface FailedCall {
  tool?: string;
  operation?: string;
  id?: string;
}

type Guide = {
  code?: AgentErrorCode;
  reason: string;
  next: string;
  retry: AgentRetry;
  retryAfterSeconds?: number;
  details?: unknown;
};

/** The operation that reads one record back, as an instruction: by its getter, or by the module's list. */
function readAgain({ operation, id }: FailedCall) {
  const module = operation?.split(".")[0];
  const getter = operation ? rpcEntry(operation)?.entry.getter : undefined;
  const which = id ? ` ${id}` : " the record";
  return getter ? `Read${which} again with read_records (${module}.${getter})` : `Read${which} again with read_records`;
}

const NOT_ALLOWED: { [Why in NotAllowedDetails["why"]]: (details: Extract<NotAllowedDetails, { why: Why }>) => Guide } = {
  area_off: ({ area }) => ({
    reason: `The person who runs kleaf decides which parts of the business each agent reaches, and ${area} is off for you.`,
    next: `Do what you can without it, and tell the person they can switch ${area} on for you in Settings > Agents, under Advanced.`,
    retry: "after_person",
  }),
  reading_off: () => ({
    reason: "The person who runs kleaf has switched reading off for you.",
    next: 'Tell the person: "Read records" is off for you in Settings > Agents.',
    retry: "after_person",
  }),
  changing_off: () => ({
    reason: "The person who runs kleaf lets you read but not change anything.",
    next: 'Tell the person what you would add or change, so they can do it, or switch on "Add and change records" for you in Settings > Agents.',
    retry: "after_person",
  }),
  prices_off: () => ({
    reason: "You cannot see prices, costs or money totals, so you cannot set them or replace a record that holds them.",
    next:
      "Leave money fields out. To change the other fields of a record that has prices, use update_record, which keeps its prices as they are. " +
      'If the task needs prices, tell the person that "See prices" is off for you in Settings > Agents.',
    retry: "after_fixing",
  }),
  never_for_agents: () => ({
    reason:
      "No agent may do this, whatever its grant: deleting, importing, undoing History, changing settings or grants, and issuing documents stay with the person.",
    next: "Tell the person what to do in kleaf themselves. Do not look for another way around it.",
    retry: "never",
  }),
  wrong_tool: ({ tool }) => ({
    reason: "read_records only reads, and change_records only adds or changes, so that your client can tell them apart.",
    next: `Send the same operation and arguments to ${tool}.`,
    retry: "after_fixing",
  }),
};

/** What to say about each failure the service or a tool throws. A code not here is kleaf's own fault. */
function guide(error: RpcError, call: FailedCall): Guide {
  if (error.is("AGENT_NOT_ALLOWED") && error.details) {
    return (NOT_ALLOWED[error.details.why] as (details: NotAllowedDetails) => Guide)(error.details);
  }
  const details = error.details as Record<string, any> | undefined;
  switch (error.code) {
    case "LOCKED":
      return {
        reason: "kleaf answers agents only while it is open, its business file is unlocked, and the local connector is on.",
        next:
          "Ask the person to open kleaf, unlock the business file and turn on the local connector in Settings > Agents. Then send the same call again: you need no restart. " +
          "If it was a change and kleaf closed while it ran, read the record first to see whether it was saved, or send it with the same retryKey.",
        retry: "after_person",
      };
    case "AGENT_GRANT_REFUSED":
      return details?.why === "paused"
        ? {
            reason: "The person who runs kleaf paused this grant.",
            next: "Tell the person your grant is paused: they can switch it back on in Settings > Agents.",
            retry: "after_person",
          }
        : {
            reason: "A grant works only with the business file it was made in, and stops as soon as it is revoked.",
            next: "Ask the person to open that business file, or to create a new grant in Settings > Agents and put its token in your MCP configuration as KLEAF_GRANT.",
            retry: "after_person",
          };
    case "RATE_LIMITED":
      return {
        reason: "A grant may make only so many calls in a minute, so that no agent slows the person's own work.",
        next: "Wait, then send the same call again. Ask for more rows a call, or fewer fields, instead of many small calls.",
        retry: "after_waiting",
        retryAfterSeconds: details?.retryAfterSeconds,
      };
    case "TOOL_NOT_FOUND":
      return { reason: "This version of kleaf has no such tool.", next: "Use one of the tools the server lists.", retry: "never" };
    case "RPC_NOT_FOUND":
      return {
        reason: "An operation is named exactly as list_operations writes it, module and function: customers.listCustomers.",
        next: details?.didYouMean?.length
          ? `Use one of these: ${details.didYouMean.join(", ")}. list_operations with their names in \`operations\` gives their arguments.`
          : "Find it with list_operations, by area or with words in `search`.",
        retry: "after_fixing",
      };
    case "VALIDATION_ERROR":
      return {
        reason: "kleaf checks every argument before it does anything, and nothing was read or saved.",
        next: details?.arguments
          ? "Fix the fields named in details.fields, using details.arguments, which is what the operation takes. Ask the person for anything you do not know: never make a value up."
          : "Fix the fields named in details.fields, then send the call again.",
        retry: "after_fixing",
      };
    case "VERSION_CONFLICT":
      return details?.expectedVersion == null
        ? {
            reason: "A change says which version of the record it was made from, so that you never overwrite what you have not seen.",
            next: `${readAgain(call)}, then send your change with the \`version\` it gives (now ${details?.currentVersion}).`,
            retry: "after_fixing",
          }
        : {
            reason: "Someone changed the record after you read it: the person in kleaf, or another agent.",
            next: `${readAgain(call)}. If your change still makes sense beside theirs, send it with version ${details?.currentVersion}.`,
            retry: "after_fixing",
          };
    case "RECORD_NOT_FOUND":
      return {
        reason: "No record has this id: it was mistyped, belongs to another kind of record, or was deleted.",
        next: "Find the record with find_records, by its name, number or phone, and use the id it gives.",
        retry: "after_fixing",
      };
    case "STATUS_CHANGE_REFUSED": {
      const to = String(details?.to);
      const action = STATUS_OPERATIONS[`${String(details?.record)}:${to}`];
      const allowed = (details?.allowed as string[] | undefined) ?? [];
      return {
        reason: action
          ? `Reaching ${to} does more than set the status, so it has its own operation.`
          : "A record's status only moves along the steps the business works by.",
        next: action
          ? action.operation
            ? `Run ${action.operation} with change_records instead.`
            : `${action.person} Tell the person.`
          : allowed.length
            ? `From here the status may become: ${allowed.join(", ")}.`
            : "This status is final. Tell the person if they expected something else.",
        retry: action?.operation || (!action && allowed.length) ? "after_fixing" : "never",
      };
    }
    case "BUSINESS_PROFILE_INCOMPLETE":
      return {
        reason: "A document to a customer carries the business's own details, and some are missing.",
        next: `Tell the person to fill in the business profile in Settings (missing: ${(details?.missing as string[] | undefined)?.join(", ") ?? "see kleaf"}).`,
        retry: "after_person",
      };
    case "SLOT_TAKEN":
    case "STAFF_CLOSED":
      return {
        reason: error.code === "SLOT_TAKEN" ? "Another appointment holds that time." : "The staff member or the business is closed then.",
        next: "Find free times with serviceAppointments.getAvailableSlots, and let the person choose one.",
        retry: "after_fixing",
      };
    case "IDEMPOTENCY_KEY_REUSED":
      return {
        reason: "This retryKey already saved a different change. A retryKey is for sending one same change again.",
        next: "Use a new retryKey for a new change.",
        retry: "after_fixing",
      };
    case "HTTP_ERROR":
      if (error.status === 404) {
        return {
          code: "RECORD_NOT_FOUND",
          reason: "A record this call names does not exist, or was deleted.",
          next: "Check each id in your arguments: find_records gives a record's id from its name, number or phone.",
          retry: "after_fixing",
        };
      }
      if (error.status === 400) {
        return {
          code: "VALIDATION_ERROR",
          reason: "The arguments have the right form, but this value does not fit the business's records. Nothing was saved.",
          next: "Correct what the message names, then send the call again. Ask the person if you do not know the right value.",
          retry: "after_fixing",
        };
      }
      if (error.status === 409) {
        return {
          code: "BUSINESS_RULE",
          reason: "The records as they are now do not allow this: a rule of the business, not a mistake in the call's form. Nothing was saved.",
          next: `${readAgain(call)} to see its state, then tell the person what the message says and what would have to change first.`,
          retry: "after_fixing",
        };
      }
  }
  return {
    code: "INTERNAL_ERROR",
    reason: "This is a fault in kleaf, not in your call. Whether a change was saved is not certain.",
    next: "Read the record or list to see whether the change is there before you send it again. If it fails twice, tell the person.",
    retry: "after_waiting",
  };
}

/** Any failure of an agent's call, as the agent is told it. A fault of kleaf's own is logged and kept vague. */
export function agentFailure(error: unknown, call: FailedCall = {}): AgentFailure {
  const known = isRpcError(error) ? error : new RpcError({ status: 500, code: "INTERNAL_ERROR", message: "Something went wrong in kleaf." });
  const { code = known.code, details = known.details, retryAfterSeconds, reason, next, retry } = guide(known, call);
  const internal = code === "INTERNAL_ERROR";
  if (internal) console.error("[connector] an agent's call failed:", error);
  return {
    error: {
      code,
      message: internal ? "Something went wrong in kleaf." : known.message,
      reason,
      next,
      retry,
      ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
      ...(call.operation ? { operation: call.operation } : {}),
      ...(details !== undefined && !internal ? { details } : {}),
    },
  };
}

/**
 * What every agent call gets while kleaf is locked, closed or has its local
 * connector off. The bridge answers with it when it can't reach the app.
 */
export const LOCKED_FAILURE = agentFailure(new RpcError({ status: 423, code: "LOCKED", message: "kleaf is locked." }));

/** The same for the person, where their agent's app shows them the words itself (a prompt they picked). */
export const LOCKED_SENTENCE = "kleaf is locked. Open kleaf, unlock your business file and turn on the local connector in Settings > Agents, then try again.";

/** What a connection from another user account on the computer is told. On Windows the pipe server says it (native/agent-pipe.c). */
export const OTHER_USER_FAILURE: AgentFailure = {
  error: {
    code: "OTHER_USER",
    message: "kleaf refused this connection: it comes from another user account on this computer.",
    reason: "kleaf answers only programs of the user account it runs in.",
    next: `${PERSON}: start this agent in the user account that runs kleaf.`,
    retry: "after_person",
  },
};

/**
 * What the Windows bridge answers when the connector's pipe exists but is closed to it: the pipe
 * is kept to one sign-in, so an agent started in another session of the same account cannot open it.
 */
export const OTHER_SESSION_FAILURE: AgentFailure = {
  error: {
    code: "OTHER_SESSION",
    message: "kleaf is open in another Windows sign-in session of this user account, which this agent cannot reach.",
    reason: "kleaf answers only programs of the sign-in session it runs in.",
    next: `${PERSON}: start this agent in the same session as kleaf.`,
    retry: "after_person",
  },
};

/** A failure as the text a tool's result carries. */
export const failureText = (failure: AgentFailure) => JSON.stringify(failure);
