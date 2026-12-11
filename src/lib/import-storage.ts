import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";
import type { RpcName } from "@/lib/rpc-api";

/** A file's rows below its header, the column (by position) each mapped field takes, and the file's name. */
export type ImportRequest = {
  rows: string[][];
  mapping: Partial<Record<string, number>>;
  fileName?: string;
  /** Catalog items: the type of every item, when no column says it. */
  itemType?: "product" | "service";
};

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
 * One import kind's preview (a read: writes nothing) and import (every row or
 * none; on refusal the RpcError's details carry the failing rows).
 */
const importCalls = (preview: RpcName, run: RpcName) => ({
  preview: (request: ImportRequest) => rpcQuery<ImportPreview>(preview, request),
  run: (request: ImportRequest) =>
    rpcMutation<ImportResult>(run, { ...request }),
});

export const { preview: previewCustomerImport, run: importCustomers } = importCalls(
  api.customers.getImportPreview,
  api.customers.importCustomers,
);
export const { preview: previewSupplierImport, run: importSuppliers } = importCalls(
  api.inventory.getSupplierImportPreview,
  api.inventory.importSuppliers,
);
export const { preview: previewCatalogImport, run: importCatalogItems } = importCalls(
  api.catalog.getImportPreview,
  api.catalog.importCatalogItems,
);
export const { preview: previewOpeningStockImport, run: importOpeningStock } = importCalls(
  api.inventory.getOpeningStockImportPreview,
  api.inventory.importOpeningStock,
);
