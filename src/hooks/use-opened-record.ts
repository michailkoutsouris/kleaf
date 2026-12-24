import { useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";

/**
 * The full record an edit dialog fills its form from: `query`'s answer read as
 * the dialog opens, then held until it closes. A cached answer that is still
 * being refreshed is waited out, and a later one never replaces it: the form
 * keeps what was typed, and its save names the version it was filled from
 * (`record.version`), so a change made elsewhere meanwhile is a conflict, not
 * overwritten. `record` is undefined until then, and for a new record.
 */
export function useOpenedRecord<T extends { id: string }>(open: boolean, id: string | undefined, query: UseQueryResult<T | null, Error>) {
  const [held, setHeld] = useState<T>();
  const record = open && id && held?.id === id ? held : undefined;
  if (held && !record) setHeld(undefined);
  const read = query.data;
  if (open && id && !record && read?.id === id && !query.isFetching) setHeld(read);
  const failed = Boolean(id) && !record && !query.isFetching && (query.isError || query.data === null);
  return { record, failed, loading: Boolean(id) && !record && !failed };
}
