import type { ReactNode } from "react";

interface EditableCollectionSectionProps {
  /** The add action, at the section's top right. */
  action?: ReactNode;
  isEmpty?: boolean;
  emptyState?: ReactNode;
  children?: ReactNode;
}

/** A list of records edited in place inside a dialog (an item's suppliers): the add action, then the rows 12px apart, or the empty state. */
const EditableCollectionSection = ({
  action,
  isEmpty = false,
  emptyState,
  children,
}: EditableCollectionSectionProps) => (
  <div className="flex flex-col gap-4">
    {action ? <div className="flex justify-end">{action}</div> : null}
    <div className="space-y-3">{isEmpty ? emptyState : children}</div>
  </div>
);

export { EditableCollectionSection };
