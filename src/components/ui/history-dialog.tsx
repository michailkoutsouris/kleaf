import type { ReactNode } from "react";

import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { DetailFacts, type Fact } from "@/components/ui/page-header";

/**
 * A party's records in a dialog (a customer's sales, a supplier's orders): a
 * line of facts over the party's related list (`children`, a list table with
 * `related`), which carries its own loading, error and empty states.
 */
export function HistoryDialog({
  open,
  onClose,
  title,
  description,
  facts,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** The party's name. */
  description?: string;
  /** Shown once the records are there. */
  facts?: Fact[];
  children: ReactNode;
}) {
  return (
    <FormDialogShell showsMoney open={open} onClose={onClose} size="3xl" allowDismiss title={title} description={description}>
      <div className="grid gap-4">
        {facts?.length ? <DetailFacts items={facts} /> : null}
        {children}
      </div>
      <FormDialogFooter cancel="Close" />
    </FormDialogShell>
  );
}
