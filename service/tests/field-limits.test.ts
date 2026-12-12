// The window's forms pick their fields from the argument schemas
// (src/features/*/form-schemas.ts), so a form and its RPC share each limit by
// construction. What is left to guard: the notes boxes that have no form
// schema, and a text bound typed as a bare number instead of a named limit.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { z } from "zod";

import { NOTES_MAX } from "../../src/shared/field-limits";
import { rpcSchemas } from "../../src/shared/rpc-schemas";

/** Every text field's longest length by its path ("items[].notes"); the two sides use different zod copies, so walk `_def`. */
function textLimits(type: unknown, path = "", out: Record<string, number> = {}): Record<string, number> {
  const def = (type as { _def?: Record<string, any> } | undefined)?._def;
  if (!def) return out;
  switch (def.typeName) {
    case "ZodEffects":
      return textLimits(def.schema, path, out);
    case "ZodOptional":
    case "ZodNullable":
    case "ZodDefault":
      return textLimits(def.innerType, path, out);
    case "ZodArray":
      return textLimits(def.type, `${path}[]`, out);
    case "ZodObject":
      for (const [key, field] of Object.entries((type as z.AnyZodObject).shape)) textLimits(field, path ? `${path}.${key}` : key, out);
      return out;
    case "ZodString": {
      const max = (def.checks as Array<{ kind: string; value: number }>).find((check) => check.kind === "max");
      if (max) out[path] = max.value;
      return out;
    }
    default:
      return out;
  }
}

// Notes the window caps at NOTES_MAX without a form schema (NotesSection or a plain
// box), by the argument path each is sent as.
const NOTES_RPCS: Array<{ rpc: keyof typeof rpcSchemas; fields: string[] }> = [
  { rpc: "invoices.createCustomerSaleInvoice", fields: ["notes"] },
  { rpc: "invoices.createDeliveryNote", fields: ["notes"] },
  { rpc: "invoices.createCreditNote", fields: ["notes"] },
  { rpc: "quotes.upsertQuote", fields: ["notes"] },
  { rpc: "inventory.reconcileStockCount", fields: ["notes", "items[].notes"] },
  { rpc: "inventory.transferStock", fields: ["notes"] },
  { rpc: "shifts.upsertShift", fields: ["notes"] },
  { rpc: "productBundles.upsertBundleComponent", fields: ["notes"] },
];

describe("field limits", () => {
  it.each(NOTES_RPCS)("$rpc takes notes of NOTES_MAX", ({ rpc, fields }) => {
    const service = textLimits(rpcSchemas[rpc]);
    for (const field of fields) expect({ field, max: service[field] }).toEqual({ field, max: NOTES_MAX });
  });

  // A text bound typed as a number in an argument schema drifts from the form's; it is named in field-limits.ts or common.ts.
  it("names every text bound in the argument schemas", () => {
    const folder = new URL("../../src/shared/rpc-schemas/", import.meta.url);
    const typed = readdirSync(folder)
      .filter((file) => file.endsWith(".ts") && file !== "common.ts")
      .flatMap((file) =>
        readFileSync(new URL(file, folder), "utf8")
          .split("\n")
          .flatMap((line, index) => (/z\.string\(\)(\.\w+\([^)]*\))*\.max\(\d/.test(line) ? [`${file}:${index + 1}`] : [])),
      );
    expect(typed).toEqual([]);
  });
});
