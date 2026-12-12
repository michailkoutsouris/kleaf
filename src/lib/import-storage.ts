import type { ZodTypeAny } from "zod";

import type { ModuleId } from "@/lib/modules";
import type { ImportField } from "@/shared/import-fields";
import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import type { RpcName } from "@/shared/rpc-catalogue";
import { validationIssues } from "@/lib/validation";

/**
 * A file's rows below its header, the column (by position) each mapped field
 * takes, the file's name and, under its field's name, the definition's
 * `fileChoice` when no column says it.
 */
export type ImportRequest = {
  rows: string[][];
  mapping: Partial<Record<string, number>>;
  fileName?: string;
} & Record<string, unknown>;

/** A value the owner picks once for the whole file, sent as `field` when no column is mapped to it. Texts are translation keys. */
export interface ImportFileChoice {
  field: string;
  label: string;
  /** The empty select's text, and what the dialog asks for when it is left empty. */
  placeholder: string;
  options: () => ReadonlyArray<{ value: string; label: string }>;
}

/** A row the import can't take: its row number in the file (the header is row 1), the field and why. */
export interface ImportRowError {
  row: number;
  field: string | null;
  message: string;
}

/** The rows as they would be imported, and why any can't be. */
export interface ImportPreview {
  records: Array<{ row: number } & Record<string, unknown>>;
  errors: ImportRowError[];
}

export type ImportResult = { imported: number; publicIds: string[] };

/**
 * One feature's import, declared next to the feature (customers/customer-import.ts
 * and the like) and run by the generic ImportDialog. Labels and texts are
 * translation keys.
 */
export interface ImportDefinition {
  module: ModuleId;
  title: string;
  intro: string;
  fields: readonly ImportField[];
  /** The previewed records' columns: a record key, its label and, for an enum, the words its values show as. */
  previewColumns: ReadonlyArray<{ key: string; label: string; value?: (value: string) => string }>;
  toImport: string;
  imported: string;
  added: string;
  failed: string;
  /** The preview RPC (a read: writes nothing) and the import RPC (every row or none; on refusal the RpcError's details carry the failing rows). */
  preview: ImportPreviewRpc;
  run: ImportRunRpc;
  /**
   * The feature's form schema, and the values its form fills in for what a file
   * can't say: each previewed row is held to it, so a row the form would refuse
   * is refused here too.
   */
  form?: { schema: ZodTypeAny; defaults: Record<string, unknown> };
  fileChoice?: ImportFileChoice;
}

// Every import's two RPCs, by the catalogue's naming: a new import needs no list kept here.
type ImportPreviewRpc = Extract<RpcName, `${string}.get${string}ImportPreview`>;
type ImportRunRpc = Extract<RpcName, `${string}.import${string}`>;

export const previewImport = (definition: ImportDefinition, request: ImportRequest): Promise<ImportPreview> =>
  rpcQuery(definition.preview, request);

export const runImport = (definition: ImportDefinition, request: ImportRequest): Promise<ImportResult> =>
  rpcMutation(definition.run, request);

/** The definition's form checks on the rows the local service previewed, on the fields the file can fill. */
export function formErrors(definition: ImportDefinition, { records }: ImportPreview, businessCountry: string | undefined): ImportRowError[] {
  const { form, fields } = definition;
  if (!form) return [];
  const imported = new Set(fields.map(({ field }) => field));
  return records.flatMap(({ row, ...record }) =>
    validationIssues(form.schema, {
      businessCountry,
      ...form.defaults,
      // A blank cell is left out, as the form leaves an empty field out.
      ...Object.fromEntries(fields.flatMap(({ field }) => (record[field] ? [[field, record[field]]] : []))),
    })
      .filter(({ field }) => imported.has(field))
      .map(({ field, message }) => ({ row, field, message })),
  );
}
