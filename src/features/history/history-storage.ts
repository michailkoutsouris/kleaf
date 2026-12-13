import { rpcMutation } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";

/** Undoes one History entry. */
export const reverseActivity = (id: string) => rpcMutation(api.activity.reverse, { id });
