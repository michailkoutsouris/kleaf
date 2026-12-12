import { noArgs } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import type { z } from "zod";

export const remindersSchemas = {
  "reminders.listReminders": noArgs,
} satisfies RpcTable<z.ZodTypeAny>;
