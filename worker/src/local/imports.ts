// Imports from a file the person picked, for every kind (customers, suppliers,
// catalog items, opening stock). The wizard reads the file and sends its rows
// below the header with the column each field takes; the kind checks each row
// as its own save does. The import is one write transaction with an
// idempotency receipt, every row or none, and one more History entry stands
// for the whole import (undone as one: IMPORTS in ./reverse.ts).
import type { z } from "zod";

import { RpcError } from "../lib/rpc-error";
import type { LocalSession } from "../routes/types";
import { HttpError } from "../session";
import type { LocalDb, LocalPool } from "./database";
import { runOrgMutation } from "./mutations";
import { activityLog } from "./schema";

export type ImportRowError = { row: number; field: string | null; message: string };
export type ImportRequest = { rows: string[][]; mapping: Record<string, number | null | undefined> };
export type CheckedRows<T> = { records: Array<{ row: number; record: T }>; errors: ImportRowError[] };

/** A 400 that names the field it is about, so an import can report it per row. */
export class FieldError extends HttpError {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(400, message);
  }
}

/**
 * Checks every row of an import: `build` turns the row's mapped cells (trimmed,
 * blanks left out) into its record or throws a FieldError, and `schema` (the
 * save's argument checks, over the same cells) reports the other fields. Row
 * numbers are the file's (row 1 is the header); all-blank rows are skipped.
 */
export async function checkImportRows<T>(
  { rows, mapping }: ImportRequest,
  fields: readonly string[],
  schema: z.ZodTypeAny,
  build: (values: Record<string, string>) => T | Promise<T>,
): Promise<CheckedRows<T>> {
  const checked: CheckedRows<T> = { records: [], errors: [] };
  for (const [index, cells] of rows.entries()) {
    const row = index + 2;
    const values: Record<string, string> = {};
    for (const field of fields) {
      const column = mapping[field];
      const value = column == null ? "" : (cells[column] ?? "").trim();
      if (value) values[field] = value;
    }
    if (Object.keys(values).length === 0) continue;

    const rowErrors: ImportRowError[] = [];
    let record: T | undefined;
    try {
      record = await build(values);
    } catch (error) {
      if (!(error instanceof FieldError)) throw error;
      rowErrors.push({ row, field: error.field, message: error.message });
    }
    const parsed = schema.safeParse(values);
    for (const issue of parsed.success ? [] : parsed.error.issues) {
      const field = String(issue.path[0] ?? "");
      if (!rowErrors.some((e) => e.field === field)) rowErrors.push({ row, field, message: issue.message });
    }
    if (rowErrors.length > 0) checked.errors.push(...rowErrors);
    else checked.records.push({ row, record: record as T });
  }
  return checked;
}

/**
 * A cell holding an amount of 0 or more: digits with one optional decimal
 * point or comma ("12", "12.5", "12,5"). Undefined when the cell is blank.
 */
export function importAmount(values: Record<string, string>, field: string, message: string) {
  const text = values[field];
  if (text == null) return undefined;
  if (!/^\d+(?:[.,]\d+)?$/.test(text)) throw new FieldError(field, message);
  return Number(text.replace(",", "."));
}

/**
 * Runs an import in one write transaction with an idempotency receipt. `check`
 * runs inside it, after the receipt, so a repeated client mutation id returns
 * the first result instead of checking the rows again. A row error refuses the
 * import before anything is written (IMPORT_ROWS_INVALID); a row that fails
 * while it is written rolls back the rows before it (IMPORT_FAILED). `write`
 * saves one record with its own History entry and returns its public id.
 */
export async function runImport<T>(
  { pool, session, args }: { pool: LocalPool; session: LocalSession; args: Record<string, any> },
  {
    operationName,
    entityType,
    entityKinds,
    check,
    write,
  }: {
    operationName: string;
    /** The History entry type that stands for the whole import, e.g. "supplier_import". */
    entityType: string;
    entityKinds: string[];
    check: (tx: LocalDb) => Promise<CheckedRows<T>>;
    write: (tx: LocalDb, record: T) => Promise<string>;
  },
) {
  const { organizationId, userId } = session;
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName,
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "not-applicable", externalEffects: "none" },
    },
    async ({ tx }) => {
      const { records, errors } = await check(tx);
      if (errors.length > 0) {
        throw new RpcError({
          status: 422,
          code: "IMPORT_ROWS_INVALID",
          message: "Some rows can't be imported, so nothing was imported.",
          details: { errors },
        });
      }
      if (records.length === 0) throw new HttpError(400, "The file has nothing to import");
      const publicIds: string[] = [];
      for (const { row, record } of records) {
        try {
          publicIds.push(await write(tx, record));
        } catch (error) {
          throw new RpcError({
            status: 500,
            code: "IMPORT_FAILED",
            message: `Row ${row} couldn't be saved, so nothing was imported.`,
            details: { errors: [{ row, field: null, message: "This row couldn't be saved." }] },
            cause: error,
          });
        }
      }
      await tx.insert(activityLog).values({
        organizationId,
        createdAt: Date.now(),
        changeSource: session.changeSource,
        action: "create",
        entityType,
        entityLabel: args.fileName?.trim() || null,
        after: { imported: publicIds.length, public_ids: publicIds },
        clientMutationId: String(args.clientMutationId),
      });
      return { result: { imported: publicIds.length, publicIds }, entityKinds, touchedSyncIds: publicIds };
    },
  );
}
