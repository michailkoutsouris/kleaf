// The records that depend on another, as the delete dialog, History's reversal
// and a refused delete's toast name them: "3 × Repair orders".
import { dependentText, type Dependent } from "@/lib/errors";

export function DependentsList({ rows }: { rows: readonly Dependent[] }) {
  return (
    <ul className="list-disc space-y-0.5 pl-5 text-foreground">
      {rows.map((row) => (
        <li key={row.label}>{dependentText(row)}</li>
      ))}
    </ul>
  );
}
