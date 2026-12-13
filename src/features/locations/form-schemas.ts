// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import { argsOf } from "@/lib/validation";

/** Operations → Locations: the address goes through AddressFields. */
export const locationSchema = argsOf("locations.upsertLocation").pick({ name: true, code: true, phone: true });
