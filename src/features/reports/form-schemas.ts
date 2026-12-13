// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import { argsOf } from "@/lib/validation";

/** A saved report's name (SaveReportDialog). */
export const savedReportSchema = argsOf("reports.saveReport").pick({ name: true });
