import { rpcMutation } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";

export interface ReverseActivityResult {
  reversed: boolean;
  alreadyReversed?: boolean;
  blockers?: Array<{ label: string; count: number }>;
  reason?: string;
}

/** Undoes one History entry. */
export const reverseActivity = (id: string) =>
  rpcMutation<ReverseActivityResult>(api.activity.reverse, {
    id,
  });
