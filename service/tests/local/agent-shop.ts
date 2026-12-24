// A small business with a wash and a wax to sell, and three agents: one that sees prices, one that
// does not (blind), and one that may add and change records but not read them (adding).
import { expect } from "vitest";

import { agentFailure } from "../../src/local/agent-errors";
import { answerAgent, runAgentTool } from "../../src/local/agent-tools";
import { AGENT_AREAS } from "../../../src/shared/agent-access";
import { addLocation, changeSettings, freshBusinessFile, mutate } from "./helpers";

const NOW = new Date("2026-12-24T10:00:00Z"); // a Thursday

export async function shop() {
  const { service } = await freshBusinessFile({ now: () => NOW, agentCallsPerMinute: 10_000 });
  await addLocation(service);
  await changeSettings(service, "settings.updateTimeZone", { timeZone: "Europe/Athens" });
  await mutate(service, "businessProfile.saveBusinessProfile", { companyName: "Test Co", address: "Ermou 1", city: "Athens", postalCode: "10563" });
  const grant = async (agentName: string, canSeePrices: boolean, canRead = true) =>
    ((await mutate(service, "agentGrants.createGrant", { agentName, areas: [...AGENT_AREAS], canChange: true, canSeePrices, canRead })) as { token: string }).token;
  const tokens = { seeing: await grant("Seeing", true), blind: await grant("Blind", false), adding: await grant("Adding", true, false) };
  const run = (tool: string, input: Record<string, unknown>, token = tokens.seeing): Promise<any> =>
    runAgentTool(service, { token, tool, input }).then((out) => JSON.parse(JSON.stringify(out)));
  const change = (operation: string, args: Record<string, unknown>, more: Record<string, unknown> = {}, token?: string) => run("change_records", { operation, arguments: args, ...more }, token);
  const update = (operation: string, record: { id: string; version: number }, set: Record<string, unknown>, more: Record<string, unknown> = {}, token?: string) =>
    run("update_record", { operation, id: record.id, version: record.version, set, ...more }, token);
  const refused = (call: Promise<unknown>, operation?: string) => call.then(() => expect.unreachable("went through"), (error) => agentFailure(error, { operation }).error as any);
  /** Why a call did not go through, as the agent's client hears it: worded for its grant. */
  const failure = (tool: string, input: Record<string, unknown>, token = tokens.seeing) =>
    answerAgent(service, { token, tool, input }).then((answer) => ("failure" in answer ? (answer.failure.error as any) : expect.unreachable("went through")));
  const sold = (customName: string, defaultPrice: number) =>
    mutate(service, "catalog.upsertCatalogItem", { customName, defaultPrice, itemType: "service", unitLabel: "pcs", manualTemplate: { templateName: customName } });
  return { service, tokens, run, change, update, refused, failure, wash: await sold("Wash", 20), wax: await sold("Wax", 35) };
}

/** What an answer's notes say, as one text. */
export const noted = (answer: { notes?: string[] }) => (answer.notes ?? []).join("\n");
