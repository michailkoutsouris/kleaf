// A record's photos and PDFs, and reading any file of the business file.
// Windows read a file through `GET /api/files/<id>` (http-adapter.ts), which
// answers with the bytes. A file is added and deleted beside its record, whose
// version stays as it is: an edit of the record open meanwhile still saves.
import { desc, eq, sql } from "drizzle-orm";

import type { EntityType } from "../../../src/shared/entity-types";
import type { RECORD_FILE_TYPES } from "../../../src/shared/field-limits";
import { HttpError } from "../lib/rpc-error";
import { PUBLIC_ID_PREFIXES } from "../lib/publicIds";
import { logEntityActivity } from "../local/activity";
import { findLive, recordNotFound, type EntityTable } from "../local/entity-store";
import { fileUrl, readFile, removeFile, storeFile } from "../local/files";
import { runMutation } from "../local/mutations";
import { customers, inventorySuppliers, purchaseOrders, recordFiles, rentalAgreements, repairOrders, vehicles } from "../local/schema";
import { defineHandler, type LocalRpcHandler, type RpcTable } from "./types";

/** The records that can hold files, by the prefix of their id (the argument schema lets no other through). */
const HOLDERS: Record<string, readonly [EntityTable, EntityType]> = {
  [PUBLIC_ID_PREFIXES.customers]: [customers, "customer"],
  [PUBLIC_ID_PREFIXES.inventorySuppliers]: [inventorySuppliers, "inventory_supplier"],
  [PUBLIC_ID_PREFIXES.vehicles]: [vehicles, "vehicle"],
  [PUBLIC_ID_PREFIXES.repairOrders]: [repairOrders, "repair_order"],
  [PUBLIC_ID_PREFIXES.purchaseOrders]: [purchaseOrders, "purchase_order"],
  [PUBLIC_ID_PREFIXES.rentalAgreements]: [rentalAgreements, "rental_agreement"],
};

/** Whether the bytes are what their type says. Files are served from the app's own address, so nothing else gets in. */
const IS_OF_TYPE: Record<(typeof RECORD_FILE_TYPES)[number], (bytes: Buffer) => boolean> = {
  "image/jpeg": (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8,
  "application/pdf": (bytes) => bytes.subarray(0, 1024).includes("%PDF-"),
};

const listed = ({ recordId: _recordId, ...file }: typeof recordFiles.$inferSelect) => ({ ...file, url: fileUrl(file.id)! });

/** What History keeps of a file: never its bytes. The record's id stands for the entry, so its history lists it. */
const logged = ({ recordId, name, mimeType, size }: typeof recordFiles.$inferSelect) => ({ publicId: recordId, name, mimeType, size });

const getFile = defineHandler("files.getFile", async ({ db, args }) => {
  const file = await readFile(db, args.id);
  if (!file) throw recordNotFound("record_file");
  return { mimeType: file.mimeType, data: file.data.toString("base64") };
});

/** A record's files, the last added first, without their bytes. */
const listRecordFiles = defineHandler("files.listRecordFiles", async ({ db, args }) => {
  const rows = await db
    .select()
    .from(recordFiles)
    .where(eq(recordFiles.recordId, args.recordId))
    .orderBy(desc(recordFiles.createdAt), sql`rowid DESC`);
  return rows.map(listed);
});

const addRecordFile = defineHandler("files.addRecordFile", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx }) => {
    const { recordId, name } = args;
    const { mimeType } = args.file;
    const [table, kind] = HOLDERS[recordId.slice(0, recordId.indexOf("-"))]!;
    if (!(await findLive(tx, table, recordId))) throw recordNotFound(kind);
    const data = Buffer.from(args.file.data, "base64");
    if (!IS_OF_TYPE[mimeType](data)) throw new HttpError(400, "Only photos and PDF files can be added.");
    const id = await storeFile(tx, { mimeType, data });
    const [file] = await tx.insert(recordFiles).values({ id, createdAt: Date.now(), recordId, name, mimeType, size: data.length }).returning();
    await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "record_file", after: logged(file) });
    return { result: listed(file) };
  }),
);

/** Deletes a file for good, its bytes too: History lists it and cannot bring it back. */
const deleteRecordFile = defineHandler("files.deleteRecordFile", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx }) => {
    const [file] = await tx.delete(recordFiles).where(eq(recordFiles.id, args.id)).returning();
    if (!file) throw recordNotFound("record_file");
    await removeFile(tx, file.id);
    await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "record_file", before: logged(file) });
    return { result: { id: file.id } };
  }),
);

export const fileHandlers = {
  "files.addRecordFile": addRecordFile,
  "files.deleteRecordFile": deleteRecordFile,
  "files.getFile": getFile,
  "files.listRecordFiles": listRecordFiles,
} satisfies RpcTable<LocalRpcHandler>;
