// What agents are told about each operation (agent-operations.ts) stays complete and true: every
// operation a grant can allow has its line, every example passes its checks, and every status that
// needs an operation of its own names one.
import { describe, expect, it } from "vitest";

import { AGENT_ROW_CAP } from "../../src/local/agent-records";
import { agentSchema, describeArguments, unknownArguments } from "../../src/local/agent-arguments";
import { AGENT_INSTRUCTIONS } from "../../src/local/agent-guide";
import { OPERATION_WORDS, SEARCHABLE, STATUS_OPERATIONS } from "../../src/local/agent-operations";
import { operationPolicy } from "../../src/local/agent-policy";
import { RPC_NAMES } from "../../../src/shared/rpc-catalogue";
import * as vocabularies from "../../../src/shared/vocabularies";
import type { StatusMachine } from "../../../src/shared/vocabulary";

const reachable = RPC_NAMES.filter((name) => operationPolicy(name));

describe("what agents are told about the operations", () => {
  it("has a line for each one a grant can allow, and for no other", () => {
    expect(Object.keys(OPERATION_WORDS).sort()).toEqual([...reachable].sort());
    for (const { summary } of Object.values(OPERATION_WORDS)) expect(summary).toMatch(/^[A-Z].*\.$/);
  });

  it.each(Object.entries(OPERATION_WORDS).filter(([, { example }]) => example))("has an example of %s that passes its checks", (operation, { example }) => {
    const schema = agentSchema(operation);
    expect(schema.safeParse(example).error?.issues ?? []).toEqual([]);
    expect(unknownArguments(schema, example)).toEqual([]);
  });

  it("has an example for every change that takes more than an id", () => {
    const needs = reachable.filter((name) => {
      if (operationPolicy(name)!.kind !== "change") return false;
      const names = Object.keys(describeArguments(agentSchema(name)) as object).map((field) => field.replace(/\?$/, ""));
      return names.some((field) => field !== "id" && field !== "expectedVersion");
    });
    expect(needs.filter((name) => !OPERATION_WORDS[name]?.example)).toEqual(["tracking.updateSerial"]);
  });

  it("names operations that exist wherever a note or a rule points to one", () => {
    const text = [AGENT_INSTRUCTIONS, ...Object.values(OPERATION_WORDS).flatMap(({ summary, note }) => [summary, note ?? ""])].join(" ");
    const named = text.match(/\b[a-z][A-Za-z]+\.(?:list|get|upsert|update|create|convert|complete|receive|save)[A-Z]\w+/g) ?? [];
    expect(named.length).toBeGreaterThan(10);
    for (const name of named) expect([name, operationPolicy(name)]).not.toEqual([name, null]);
    for (const { list, open } of SEARCHABLE) expect([operationPolicy(list)?.kind, operationPolicy(open)?.kind]).toEqual(["read", "read"]);
  });

  it("has a way to reach every status only an action reaches", () => {
    const machines = Object.entries(vocabularies).filter(([name]) => name.endsWith("_MACHINE")) as Array<[string, StatusMachine<string>]>;
    const reached = machines.flatMap(([, machine]) => Object.keys(machine.actions));
    expect(machines.length).toBeGreaterThan(5);
    expect(Object.keys(STATUS_OPERATIONS).map((key) => key.split(":")[1]).sort()).toEqual(reached.sort());
    for (const { operation } of Object.values(STATUS_OPERATIONS)) if (operation) expect(operationPolicy(operation)?.kind).toBe("change");
  });

  it("keeps the server's instructions within what clients pass on", () => {
    expect(AGENT_INSTRUCTIONS.length).toBeLessThan(2_000);
    expect(AGENT_ROW_CAP).toBe(50);
  });
});
